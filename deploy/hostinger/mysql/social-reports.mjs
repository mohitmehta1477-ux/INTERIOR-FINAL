/** Node-only: the media library, the department reports and the figures read back from YouTube, Facebook and Instagram.
 * The Head sees the whole department, a Manager the people in their reporting line, everyone else only their own work. Platform figures are stored as fetched
 * and a figure a platform does not give stays empty. */
import { z } from 'zod';
import { periodStart } from './social-rules.mjs';
import { socialIso, socialScope, socialSqlDate, socialVisible } from './social.mjs';
import { credentialsKeyReady, decryptCredentials } from './social-credentials.mjs';
import { noteSocialSync } from './social-connect.mjs';
import { PlatformError, fetchAccountPosts, fetchAccountStats, fetchPostStats } from './social-platforms.mjs';
import { noteInsightSync, storePostDetails, syncDailyInsights } from './social-insights-sync.mjs';

const PLATFORMS = ['youtube', 'facebook', 'instagram'];
const PERIODS = ['daily', 'weekly', 'monthly'];
const numberOrNull = (value) => (value === null || value === undefined ? null : Number(value));

/** Every file of the tasks this person can open: briefs' reference files, raw footage and submitted work. */
export async function socialLibrary(pool, token) {
  const a = await socialScope(pool, token);
  const scope = socialVisible(a, true);
  const [rows] = await pool.execute(`SELECT f.id,f.name,f.mime,COALESCE(s.size,LENGTH(f.bytes)) size,f.created_at,COALESCE(m.kind,'work') kind,u.full_name uploaded_by,t.id task_id,t.title,t.status,t.category,p.full_name assignee
    FROM hostinger_social_files f JOIN hostinger_social_tasks t ON t.id=f.task_id LEFT JOIN hostinger_social_task_extras x ON x.task_id=t.id
    LEFT JOIN hostinger_social_file_meta m ON m.file_id=f.id LEFT JOIN hostinger_social_file_store s ON s.file_id=f.id LEFT JOIN profiles u ON u.id=COALESCE(m.uploaded_by,t.assignee_id) LEFT JOIN profiles p ON p.id=t.assignee_id
    WHERE ${scope.where} ORDER BY f.created_at DESC LIMIT 300`, scope.values);
  return { files: rows.map((f) => ({ id: f.id, name: f.name, mime: f.mime, size: Number(f.size), createdAt: socialIso(f.created_at), kind: f.kind, uploadedBy: f.uploaded_by ?? null, taskId: f.task_id, taskTitle: f.title, taskStatus: f.status, category: f.category, assignee: f.assignee ?? null })) };
}

async function summary(pool, scope, now) {
  const rows = [];
  for (const period of PERIODS) {
    const start = socialSqlDate(periodStart(now, period).toISOString());
    const [tasks] = await pool.execute(`SELECT COALESCE(SUM(t.created_at >= ?),0) assigned, COALESCE(SUM(t.submitted_at >= ?),0) submitted, COALESCE(SUM(t.approved_at >= ?),0) approved, COALESCE(SUM(t.completed_at >= ?),0) completed FROM hostinger_social_tasks t WHERE ${scope.where}`, [start, start, start, start, ...scope.values]);
    const [posts] = await pool.execute(`SELECT COUNT(*) n FROM hostinger_social_publications p JOIN hostinger_social_tasks t ON t.id=p.task_id WHERE p.status='published' AND p.published_at >= ? AND ${scope.where}`, [start, ...scope.values]);
    rows.push({ period, assigned: Number(tasks[0].assigned), submitted: Number(tasks[0].submitted), approved: Number(tasks[0].approved), completed: Number(tasks[0].completed), published: Number(posts[0].n) });
  }
  return rows;
}

async function productivity(pool, scope) {
  const [people] = await pool.execute(`SELECT t.assignee_id id, p.full_name name, COUNT(*) tasks, COALESCE(SUM(t.status IN ('approved','scheduled','published','completed')),0) completed, COALESCE(SUM(t.status IN ('approved','scheduled','published','completed') AND t.approved_at <= t.deadline),0) on_time,
    COALESCE(SUM(t.revisions),0) revisions, AVG(TIMESTAMPDIFF(MINUTE,t.started_at,t.submitted_at)) turnaround
    FROM hostinger_social_tasks t LEFT JOIN profiles p ON p.id=t.assignee_id WHERE ${scope.where} GROUP BY t.assignee_id,p.full_name ORDER BY p.full_name LIMIT 200`, scope.values);
  const [time] = await pool.execute(`SELECT t.assignee_id id, COALESCE(SUM(TIMESTAMPDIFF(SECOND,e.started_at,COALESCE(e.ended_at,UTC_TIMESTAMP(6)))),0) seconds
    FROM hostinger_social_time_entries e JOIN hostinger_social_tasks t ON t.id=e.task_id WHERE ${scope.where} GROUP BY t.assignee_id`, scope.values);
  const tracked = new Map(time.map((row) => [row.id, Number(row.seconds)]));
  return people.map((p) => ({ id: p.id, name: p.name ?? 'Former employee', tasks: Number(p.tasks), completed: Number(p.completed), onTime: Number(p.on_time), revisions: Number(p.revisions), trackedSeconds: tracked.get(p.id) ?? 0, turnaroundMinutes: p.turnaround === null ? null : Math.round(Number(p.turnaround)) }));
}

async function content(pool, scope) {
  const [tasks] = await pool.execute(`SELECT t.id,t.title,t.category,t.status,t.approved_at,p.full_name assignee FROM hostinger_social_tasks t LEFT JOIN profiles p ON p.id=t.assignee_id WHERE t.approved_at IS NOT NULL AND ${scope.where} ORDER BY t.approved_at DESC LIMIT 100`, scope.values);
  if (!tasks.length) return [];
  const [posts] = await pool.query('SELECT task_id,platform,status,url,published_at,scheduled_at FROM hostinger_social_publications WHERE task_id IN (?)', [tasks.map((t) => t.id)]);
  return tasks.map((t) => ({ id: t.id, title: t.title, category: t.category, status: t.status, approvedAt: socialIso(t.approved_at), assignee: t.assignee ?? null, publications: posts.filter((p) => p.task_id === t.id).map((p) => ({ platform: p.platform, status: p.status, url: p.url ?? null, publishedAt: socialIso(p.published_at), scheduledAt: socialIso(p.scheduled_at) })) }));
}

async function platforms(pool, a, scope) {
  const [posts] = await pool.execute(`SELECT p.platform, COALESCE(SUM(p.status='published'),0) published, COALESCE(SUM(p.status='scheduled'),0) scheduled FROM hostinger_social_publications p JOIN hostinger_social_tasks t ON t.id=p.task_id WHERE ${scope.where} GROUP BY p.platform`, scope.values);
  const [stats] = await pool.execute(`SELECT s.platform, COUNT(*) measured, SUM(s.views) views, SUM(s.likes) likes, SUM(s.comments) comments, SUM(s.shares) shares, SUM(s.reach) reach, MAX(s.fetched_at) fetched_at FROM hostinger_social_post_analytics s JOIN hostinger_social_tasks t ON t.id=s.task_id WHERE ${scope.where} GROUP BY s.platform`, scope.values);
  // Account-wide figures (followers) belong to the team, so only Head and Manager see them.
  const [accounts] = a.manager ? await pool.execute('SELECT s.platform,s.followers,s.views,s.posts,s.fetched_at FROM hostinger_social_account_analytics s WHERE s.day = (SELECT MAX(d.day) FROM hostinger_social_account_analytics d WHERE d.platform = s.platform)') : [[]];
  return PLATFORMS.map((platform) => {
    const p = posts.find((row) => row.platform === platform), s = stats.find((row) => row.platform === platform), acc = accounts.find((row) => row.platform === platform);
    return {
      platform, published: Number(p?.published ?? 0), scheduled: Number(p?.scheduled ?? 0), measuredPosts: Number(s?.measured ?? 0),
      views: numberOrNull(s?.views), likes: numberOrNull(s?.likes), comments: numberOrNull(s?.comments), shares: numberOrNull(s?.shares), reach: numberOrNull(s?.reach),
      followers: numberOrNull(acc?.followers), accountViews: numberOrNull(acc?.views), accountPosts: numberOrNull(acc?.posts), fetchedAt: socialIso(acc?.fetched_at ?? s?.fetched_at),
    };
  });
}

export async function socialReports(pool, token, now = new Date()) {
  const a = await socialScope(pool, token);
  const scope = socialVisible(a);
  const [connected] = a.manager ? await pool.execute('SELECT platform FROM hostinger_social_accounts') : [[]];
  return {
    canManage: a.manager,
    summary: await summary(pool, scope, now),
    productivity: await productivity(pool, scope),
    content: await content(pool, scope),
    platforms: await platforms(pool, a, scope),
    connected: connected.map((row) => row.platform),
    analyticsReady: credentialsKeyReady(),
  };
}

/** Stores the account's own latest posts, made in the CRM or outside it. Waits quietly until the table is imported, and when the platform does not allow the list. */
async function storeAccountPosts(pool, platform, credentials, deps) {
  try { await pool.execute('SELECT 1 FROM hostinger_social_platform_posts LIMIT 1'); } catch (error) { if (error?.code === 'ER_NO_SUCH_TABLE') return []; throw error; }
  let posts;
  try { posts = await fetchAccountPosts(platform, { fetch: deps.fetch, credentials }); }
  catch (error) { if (error instanceof PlatformError && ['permission', 'refused'].includes(error.category)) return []; throw error; }
  // Only the newest posts are asked for reach and views one by one; an older post keeps the figure read before.
  for (const p of posts) {
    await pool.execute('INSERT INTO hostinger_social_platform_posts (platform,external_id,title,url,published_at,views,likes,comments,shares,reach,fetched_at) VALUES (?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP(6)) ON DUPLICATE KEY UPDATE title=VALUES(title),url=VALUES(url),published_at=VALUES(published_at),views=COALESCE(VALUES(views),views),likes=VALUES(likes),comments=VALUES(comments),shares=COALESCE(VALUES(shares),shares),reach=COALESCE(VALUES(reach),reach),fetched_at=VALUES(fetched_at)',
      [platform, p.externalId, p.title, p.url, p.publishedAt ? socialSqlDate(p.publishedAt) : null, p.views, p.likes, p.comments, p.shares, p.reach]);
  }
  return posts;
}

const FRESH_MINUTES = 10;
/** Reads figures for one connected platform. Returns how many posts were measured, or the short reason it stopped. */
async function refreshPlatform(pool, account, deps) {
  const platform = account.platform;
  let credentials;
  try { credentials = decryptCredentials(account.encrypted_credentials, deps.env); } catch { return { platform, ok: false, reason: 'credentials-unreadable', posts: 0 }; }
  try {
    const stats = await fetchAccountStats(platform, { fetch: deps.fetch, credentials });
    await pool.execute('INSERT INTO hostinger_social_account_analytics (platform,day,followers,views,posts,fetched_at) VALUES (?,UTC_DATE(),?,?,?,UTC_TIMESTAMP(6)) ON DUPLICATE KEY UPDATE followers=VALUES(followers),views=VALUES(views),posts=VALUES(posts),fetched_at=VALUES(fetched_at)', [platform, stats.followers, stats.views, stats.posts]);
    const listed = await storeAccountPosts(pool, platform, credentials, deps);
    await storePostDetails(pool, platform, listed);
    // The day-by-day figures of the dashboard are part of this same reading, so there is one job and one timer.
    await syncDailyInsights(pool, platform, credentials, deps);
    // Posts this CRM published carry the platform's own post ID; one already in the account's list is not asked for again.
    const [jobs] = await pool.execute("SELECT task_id,external_id FROM hostinger_social_publish_jobs WHERE platform = ? AND status='published' AND external_id IS NOT NULL ORDER BY finished_at DESC LIMIT 50", [platform]);
    let posts = 0;
    for (const job of jobs) {
      let s;
      try { s = listed.find((p) => p.externalId === job.external_id) ?? await fetchPostStats(platform, { fetch: deps.fetch, credentials, externalId: job.external_id }); }
      catch (error) { if (error instanceof PlatformError && error.category === 'refused') continue; throw error; }
      await pool.execute('INSERT INTO hostinger_social_post_analytics (task_id,platform,external_id,views,likes,comments,shares,reach,fetched_at) VALUES (?,?,?,?,?,?,?,?,UTC_TIMESTAMP(6)) ON DUPLICATE KEY UPDATE external_id=VALUES(external_id),views=VALUES(views),likes=VALUES(likes),comments=VALUES(comments),shares=VALUES(shares),reach=VALUES(reach),fetched_at=VALUES(fetched_at)', [job.task_id, platform, job.external_id, s.views, s.likes, s.comments, s.shares, s.reach]);
      posts += 1;
    }
    await noteSocialSync(pool, platform);
    await noteInsightSync(pool, platform);
    return { platform, ok: true, posts, listed: listed.length };
  } catch (error) {
    // Never return or log provider text or tokens; only the short category.
    const reason = error instanceof PlatformError ? error.category : 'refused';
    console.error('hostinger social analytics:', platform, reason);
    if (reason === 'auth' || reason === 'permission') await noteSocialSync(pool, platform, reason);
    await noteInsightSync(pool, platform, reason);
    return { platform, ok: false, reason, posts: 0 };
  }
}

/** Reads fresh figures from every connected platform. deps: { fetch, env?, minAgeMinutes? }. Read-only on the platforms. */
export async function refreshSocialAnalytics(pool, deps) {
  const env = deps.env ?? process.env;
  try {
    if (!credentialsKeyReady(env)) return { ready: false, platforms: [] };
    const [accounts] = await pool.execute('SELECT a.platform,a.encrypted_credentials,(SELECT MAX(s.fetched_at) FROM hostinger_social_account_analytics s WHERE s.platform=a.platform) fetched_at FROM hostinger_social_accounts a');
    const results = [];
    for (const account of accounts) {
      const age = account.fetched_at ? (Date.now() - new Date(socialIso(account.fetched_at)).getTime()) / 60000 : Infinity;
      if (age < (deps.minAgeMinutes ?? FRESH_MINUTES)) { results.push({ platform: account.platform, ok: true, posts: 0, skipped: true }); continue; }
      results.push(await refreshPlatform(pool, account, { fetch: deps.fetch, env }));
    }
    return { ready: true, platforms: results };
  } catch (error) {
    if (error?.code === 'ER_NO_SUCH_TABLE') return { ready: false, platforms: [], tablesMissing: true };
    throw error;
  }
}

/** Head, Manager or Super Admin asks for fresh figures now. */
export async function requestSocialAnalytics(pool, token, deps) {
  const a = await socialScope(pool, token);
  if (!a.manager) throw new Error('permission-denied');
  return refreshSocialAnalytics(pool, deps);
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)));
const FIGURES = ['views', 'reach', 'likes', 'comments', 'shares'];
const indiaDay = (date) => new Date(date.getTime() + 330 * 60000).toISOString().slice(0, 10);
/** A total of the figures the platform gave; empty when it gave none, never zero. */
const total = (rows, name) => { const given = rows.map((row) => row[name]).filter((value) => value !== null); return given.length ? given.reduce((sum, value) => sum + value, 0) : null; };

/** Account and post figures as the platforms reported them, for posts published between two days (India time), with follower growth from the daily readings.
 * input: { platform?: 'all' | name, from?: 'YYYY-MM-DD', to?: 'YYYY-MM-DD' }. Account-wide, so Head, Manager and Super Admin only. */
export async function socialAnalytics(pool, token, input, now = new Date()) {
  const d = z.object({ platform: z.enum(['all', ...PLATFORMS]).default('all'), from: day.optional(), to: day.optional() }).strict().parse(input ?? {});
  const a = await socialScope(pool, token);
  if (!a.manager) throw new Error('permission-denied');
  const to = d.to ?? indiaDay(now), from = d.from ?? indiaDay(new Date(Date.parse(`${to}T00:00:00Z`) - 29 * 86400000));
  if (from > to) throw new Error('invalid-date-range');
  const names = d.platform === 'all' ? PLATFORMS : [d.platform];
  const start = socialSqlDate(new Date(`${from}T00:00:00+05:30`).toISOString()), end = socialSqlDate(new Date(Date.parse(`${to}T00:00:00+05:30`) + 86400000).toISOString());
  let rows;
  try {
    [rows] = await pool.query(`SELECT p.platform,p.external_id,p.title,p.url,p.published_at,p.views,p.likes,p.comments,p.shares,p.reach,p.fetched_at,
      EXISTS (SELECT 1 FROM hostinger_social_publish_jobs j WHERE j.platform=p.platform AND j.external_id=p.external_id) crm
      FROM hostinger_social_platform_posts p WHERE p.platform IN (?) AND p.published_at >= ? AND p.published_at < ? ORDER BY p.published_at DESC LIMIT 300`, [names, start, end]);
  } catch (error) {
    if (error?.code === 'ER_NO_SUCH_TABLE') return { ready: false, from, to, platform: d.platform, platforms: [], posts: [] };
    throw error;
  }
  const posts = rows.map((p) => ({ platform: p.platform, id: p.external_id, title: p.title, url: p.url ?? null, publishedAt: socialIso(p.published_at), fromCrm: Number(p.crm) === 1, fetchedAt: socialIso(p.fetched_at), ...Object.fromEntries(FIGURES.map((name) => [name, numberOrNull(p[name])])) }));
  const [readings] = await pool.query("SELECT platform,DATE_FORMAT(day,'%Y-%m-%d') day,followers FROM hostinger_social_account_analytics WHERE platform IN (?) AND day <= ? AND followers IS NOT NULL ORDER BY day", [names, to]);
  const platforms = names.map((platform) => {
    const mine = posts.filter((p) => p.platform === platform), days = readings.filter((r) => r.platform === platform);
    const last = days.at(-1), first = days.findLast((r) => r.day <= from) ?? days[0];
    // Growth needs two different daily readings; with one reading there is nothing to compare.
    const growth = last && first && first.day !== last.day ? Number(last.followers) - Number(first.followers) : null;
    return { platform, posts: mine.length, ...Object.fromEntries(FIGURES.map((name) => [name, total(mine, name)])), followers: numberOrNull(last?.followers), growth, growthSince: growth === null ? null : first.day };
  });
  return { ready: true, from, to, platform: d.platform, platforms, posts };
}

/** The latest actions on the tasks this person can open, newest first: who did what, when, and on which task. */
export async function socialActivity(pool, token) {
  const a = await socialScope(pool, token);
  const scope = socialVisible(a, true);
  const [rows] = await pool.execute(`SELECT e.id,e.action,e.note,e.created_at,u.full_name actor,t.id task_id,t.title,t.category
    FROM hostinger_social_events e JOIN hostinger_social_tasks t ON t.id=e.task_id LEFT JOIN hostinger_social_task_extras x ON x.task_id=t.id LEFT JOIN profiles u ON u.id=e.actor_id
    WHERE ${scope.where} ORDER BY e.created_at DESC, e.id LIMIT 200`, scope.values);
  return { events: rows.map((e) => ({ id: e.id, action: e.action, note: e.note ?? '', createdAt: socialIso(e.created_at), actor: e.actor ?? null, taskId: e.task_id, taskTitle: e.title, category: e.category })) };
}
