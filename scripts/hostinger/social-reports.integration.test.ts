import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';
import { linkSocialHrms } from './social-hrms';
import { fetchAccountPosts, fetchAccountStats, fetchPostStats } from '../../deploy/hostinger/mysql/social-platforms.mjs';

const socketPath = process.env.HOSTINGER_TEST_SOCKET;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from('creative')]).toString('base64');
const hours = (n: number) => new Date(Date.now() + n * 3600000).toISOString();
type Reply = { status?: number; json?: unknown };
const meta = { accountId: '1234', accessToken: 'synthetic-token', clientId: '', clientSecret: '', refreshToken: '' };
function platform(replies: Reply[]) {
  const urls: string[] = [];
  const fetch = async (url: string | URL) => {
    urls.push(String(url));
    const reply = replies.shift();
    if (!reply) throw new Error('unexpected request');
    return new Response(JSON.stringify(reply.json ?? {}), { status: reply.status ?? 200 });
  };
  return { fetch, urls };
}

const posted = (daysAgo: number) => new Date(Date.now() - daysAgo * 86400000).toISOString();
/** A day in India time, n days before today. */
const day = (n: number) => new Date(Date.now() + 330 * 60000 - n * 86400000).toISOString().slice(0, 10);
/** One reading of the channel: its totals, its two latest videos (vid1 from the CRM, out1 uploaded outside it) and a refused shares report. */
const youtubeReplies = (): Reply[] => [{ json: { items: [{ statistics: { subscriberCount: '5400', viewCount: '120000', videoCount: '61' } }] } }, { json: { items: [{ contentDetails: { relatedPlaylists: { uploads: 'UU123' } } }] } },
  { json: { items: [{ contentDetails: { videoId: 'vid1' } }, { contentDetails: { videoId: 'out1' } }] } },
  { json: { items: [{ id: 'vid1', snippet: { title: 'Launch reel', publishedAt: posted(2) }, statistics: { viewCount: '1500', likeCount: '90' } }, { id: 'out1', snippet: { title: 'Uploaded in YouTube Studio', publishedAt: posted(40) }, statistics: { viewCount: '300', likeCount: '10', commentCount: '2' } }] } },
  { status: 403, json: { error: { errors: [{ reason: 'forbidden' }] } } }, { json: { items: [{ contentDetails: { videoId: 'vid1' } }] } }];
const row = (body: { platforms: { platform: string }[] }, name: string) => body.platforms.find((p) => p.platform === name);

describe('figures read back from the social platforms', () => {
  it('reads a Facebook post with its reach, and leaves a figure empty when Facebook refuses the insights', async () => {
    const p = platform([{ json: { shares: { count: 3 }, likes: { summary: { total_count: 40 } }, comments: { summary: { total_count: 5 } } } }, { json: { data: [{ name: 'post_impressions', values: [{ value: 900 }] }, { name: 'post_impressions_unique', values: [{ value: 650 }] }] } }]);
    expect(await fetchPostStats('facebook', { fetch: p.fetch, credentials: meta, externalId: '1234_88' })).toEqual({ views: 900, likes: 40, comments: 5, shares: 3, reach: 650 });
    expect(new URL(p.urls[0] ?? '').pathname).toBe('/v21.0/1234_88');
    const refused = platform([{ json: { likes: { summary: { total_count: 2 } } } }, { status: 400, json: { error: { code: 100 } } }]);
    expect(await fetchPostStats('facebook', { fetch: refused.fetch, credentials: meta, externalId: '1234_89' })).toEqual({ views: null, likes: 2, comments: null, shares: null, reach: null });
  });

  it('reads Instagram likes, comments and reach, and the follower count of the account', async () => {
    const p = platform([{ json: { like_count: 12, comments_count: 4 } }, { json: { data: [{ name: 'reach', values: [{ value: 300 }] }, { name: 'views', values: [{ value: 800 }] }] } }, { json: { followers_count: 2100, media_count: 87 } }]);
    expect(await fetchPostStats('instagram', { fetch: p.fetch, credentials: meta, externalId: 'm1' })).toEqual({ views: 800, likes: 12, comments: 4, shares: null, reach: 300 });
    expect(await fetchAccountStats('instagram', { fetch: p.fetch, credentials: meta })).toEqual({ followers: 2100, views: null, posts: 87 });
  });

  it('lists the account\'s own posts, made in the CRM or outside it, with only the figures each platform gives', async () => {
    const yt = platform([{ json: { items: [{ contentDetails: { relatedPlaylists: { uploads: 'UU123' } } }] } }, { json: { items: [{ contentDetails: { videoId: 'a1' } }, { contentDetails: { videoId: 'b2' } }] } },
      { json: { items: [{ id: 'a1', snippet: { title: 'Site tour', publishedAt: '2026-12-01T05:00:00Z' }, statistics: { viewCount: '700', likeCount: '30', commentCount: '4' } }, { id: 'b2', snippet: { title: 'Kitchen', publishedAt: '2026-12-03T05:00:00Z' }, statistics: { viewCount: '90' } }] } },
      { json: { rows: [['a1', 700, 12]] } }]);
    expect(await fetchAccountPosts('youtube', { fetch: yt.fetch, credentials: meta })).toEqual([
      { externalId: 'a1', title: 'Site tour', url: 'https://www.youtube.com/watch?v=a1', publishedAt: '2026-12-01T05:00:00.000Z', views: 700, likes: 30, comments: 4, shares: 12, reach: null, thumbnail: null, durationSeconds: null, kind: 'video' },
      { externalId: 'b2', title: 'Kitchen', url: 'https://www.youtube.com/watch?v=b2', publishedAt: '2026-12-03T05:00:00.000Z', views: 90, likes: null, comments: null, shares: null, reach: null, thumbnail: null, durationSeconds: null, kind: 'video' },
    ]);
    const ig = platform([{ json: { data: [{ id: 'm9', caption: 'New  villa\nreel', permalink: 'https://www.instagram.com/p/m9/', timestamp: '2026-12-02T10:00:00+0000', like_count: 15, comments_count: 2 }] } }, { json: { data: [{ name: 'reach', values: [{ value: 410 }] }, { name: 'shares', values: [{ value: 6 }] }] } }]);
    expect(await fetchAccountPosts('instagram', { fetch: ig.fetch, credentials: meta })).toMatchObject([{ externalId: 'm9', title: 'New villa reel', url: 'https://www.instagram.com/p/m9/', publishedAt: '2026-12-02T10:00:00.000Z', views: null, likes: 15, comments: 2, shares: 6, reach: 410 }]);
    expect(new URL(ig.urls[0] ?? '').pathname).toBe('/v21.0/1234/media');
    const fb = platform([{ json: { data: [{ id: '1234_7', message: 'Open house', permalink_url: 'https://www.facebook.com/1234/posts/7', created_time: '2026-12-04T08:00:00+0000', shares: { count: 2 }, likes: { summary: { total_count: 21 } }, comments: { summary: { total_count: 3 } } }] } }, { status: 400, json: { error: { code: 100 } } }]);
    expect(await fetchAccountPosts('facebook', { fetch: fb.fetch, credentials: meta })).toMatchObject([{ externalId: '1234_7', title: 'Open house', url: 'https://www.facebook.com/1234/posts/7', publishedAt: '2026-12-04T08:00:00.000Z', views: null, likes: 21, comments: 3, shares: 2, reach: null }]);
    expect(new URL(fb.urls[0] ?? '').pathname).toBe('/v21.0/1234/posts');
  });
});

describe.skipIf(!socketPath)('Hostinger social media library, reports and platform figures on isolated MySQL', () => {
  let pool: mysql.Pool, handler: (r: Request) => Promise<Response>;
  const origin = 'https://crm.example.invalid';
  const admin = randomUUID(), head = randomUUID(), manager = randomUUID(), editor = randomUUID(), designer = randomUUID(), outsider = randomUUID();
  const social = randomUUID(), design = randomUUID();
  const tokens = new Map<string, string>();
  const keyBefore = process.env.SOCIAL_CREDENTIALS_KEY;
  let replies: Reply[] = [];
  const requests: string[] = [];
  const platformFetch = async (url: string | URL) => {
    requests.push(String(url));
    const reply = replies.shift();
    if (!reply) throw new Error('unexpected request');
    return new Response(JSON.stringify(reply.json ?? {}), { status: reply.status ?? 200 });
  };
  async function call(id: string, action: string, data?: unknown, headers: Record<string, string> = {}) {
    const cookie = `__Host-crm_session=${tokens.get(id)}`;
    const res = await handler(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin, cookie, ...headers }, body: JSON.stringify(data === undefined ? { action } : { action, data }) }));
    return { status: res.status, body: await res.json() };
  }
  const upload = { 'x-crm-upload': 'social' };
  const change = (id: string, data: unknown) => call(id, 'social-change', data, upload);
  const file = { name: 'cut.png', mime: 'image/png', data: png };
  /** A task taken to Approved, with one reference file from the manager and one submitted file. */
  async function approved(title: string, assigneeId: string) {
    const id = String((await call(manager, 'social-create', { title, category: 'social_media', priority: 'high', assigneeId, instructions: 'Post for the page', startAt: hours(-1), deadline: hours(48), target: 1 })).body.id);
    expect((await call(manager, 'social-upload', { id, kind: 'brief', file: { ...file, name: 'reference.png' } }, upload)).status).toBe(201);
    await change(assigneeId, { id, action: 'start' });
    await change(assigneeId, { id, action: 'submit', delivered: 1, file });
    await change(manager, { id, action: 'review' });
    expect((await change(manager, { id, action: 'approve', quality: 5 })).status).toBe(200);
    return id;
  }

  beforeAll(async () => {
    process.env.SOCIAL_CREDENTIALS_KEY = 'cd'.repeat(32);
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('CREATE DATABASE social_reports_test'); await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'social_reports_test', multipleStatements: true, timezone: 'Z', dateStrings: true });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/social-schema.sql', 'mysql/social-publish-schema.sql', 'mysql/social-workflow-schema.sql', 'mysql/social-media-schema.sql', 'mysql/social-analytics-schema.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    await pool.execute("INSERT INTO departments (id,name,head_id) VALUES (?,'Social Media',?),(?,'Design',NULL)", [social, head, design]);
    const people: [string, string, string | null, string | null, string][] = [
      [admin, 'super_admin', null, null, 'Director'], [head, 'team_head', social, null, 'Social Media Head'], [manager, 'team_member', social, head, 'Social Media Manager'],
      [editor, 'team_member', social, manager, 'Video Editor'], [designer, 'team_member', social, manager, 'Graphic Designer'], [outsider, 'team_member', design, null, 'Draftsman'],
    ];
    for (const [id, role, dept, mgr, designation] of people) {
      await pool.execute('INSERT INTO profiles (id,email,full_name,phone,is_active,joined_on,department_id,manager_id,designation) VALUES (?,?,?,?,1,?,?,?,?)', [id, `${id}@example.invalid`, designation, '+919800000001', '2026-01-01', dept, mgr, designation]);
      await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)', [randomUUID(), id, role]);
      await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?,?,UTC_TIMESTAMP(6))', [id, `${id}@example.invalid`]);
      const s = createSession(); tokens.set(id, s.token); await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)', [s.tokenHash, id, s.expiresAt]);
    }
    await linkSocialHrms(pool, social);
    handler = createAccountHandler({ pool, origin, consumeRateLimit: async () => true, socialFetch: platformFetch });
  });
  afterAll(async () => {
    if (keyBefore === undefined) delete process.env.SOCIAL_CREDENTIALS_KEY; else process.env.SOCIAL_CREDENTIALS_KEY = keyBefore;
    if (pool) { await pool.query('DROP DATABASE social_reports_test'); await pool.end(); }
  });

  let reel = '';
  it('lists every file of the team for Head and Manager, and only their own tasks\' files for an employee', async () => {
    reel = await approved('Launch reel', editor);
    await approved('Festive poster', designer);
    expect((await call(outsider, 'social-library')).status).toBe(403);
    const all = (await call(manager, 'social-library')).body.files;
    expect(all).toHaveLength(4);
    expect(all.filter((f: { kind: string }) => f.kind === 'brief').map((f: { uploadedBy: string }) => f.uploadedBy)).toEqual(['Social Media Manager', 'Social Media Manager']);
    const own = (await call(editor, 'social-library')).body.files;
    expect(own.map((f: { taskId: string }) => f.taskId)).toEqual([reel, reel]);
    expect(own.map((f: { kind: string; name: string }) => `${f.kind}:${f.name}`).toSorted()).toEqual(['brief:reference.png', 'work:cut.png']);
    expect(own[0].size).toBeGreaterThan(0);
  });

  it('reports the department by day, week and month, productivity per person and the approved content', async () => {
    await pool.execute("INSERT INTO hostinger_social_publications (id,task_id,platform,published_at,url,status) VALUES (?,?,'youtube',UTC_TIMESTAMP(6),'https://www.youtube.com/watch?v=vid1','published')", [randomUUID(), reel]);
    await pool.execute('UPDATE hostinger_social_time_entries SET started_at = ended_at - INTERVAL 2 HOUR WHERE task_id = ?', [reel]);
    const report = (await call(manager, 'social-reports')).body;
    expect(report.canManage).toBe(true);
    expect(report.summary.map((s: { period: string }) => s.period)).toEqual(['daily', 'weekly', 'monthly']);
    expect(report.summary[2]).toMatchObject({ assigned: 2, submitted: 2, approved: 2, completed: 0, published: 1 });
    const person = report.productivity.find((p: { id: string }) => p.id === editor);
    // Approved work is done work, also before the task is closed.
    expect(person).toMatchObject({ name: 'Video Editor', tasks: 1, completed: 1, revisions: 0, trackedSeconds: 7200 });
    expect(report.content.map((c: { title: string }) => c.title).toSorted()).toEqual(['Festive poster', 'Launch reel']);
    expect(report.content.find((c: { id: string }) => c.id === reel).publications).toMatchObject([{ platform: 'youtube', status: 'published', url: 'https://www.youtube.com/watch?v=vid1' }]);
    expect(row(report, 'youtube')).toMatchObject({ published: 1, scheduled: 0, views: null, followers: null });
    // An employee's report covers only their own work and never the account's follower figures.
    const mine = (await call(designer, 'social-reports')).body;
    expect(mine.canManage).toBe(false);
    expect(mine.summary[2]).toMatchObject({ assigned: 1, approved: 1, published: 0 });
    expect(mine.productivity.map((p: { id: string }) => p.id)).toEqual([designer]);
    expect(mine.content.map((c: { title: string }) => c.title)).toEqual(['Festive poster']);
    expect((await call(outsider, 'social-reports')).status).toBe(403);
  });

  it('reads YouTube figures for posts the CRM published, for Head or Manager only, and never invents a missing figure', async () => {
    expect((await call(admin, 'social-save-account', { platform: 'youtube', accountId: 'UC123', accessToken: 'synthetic-token' })).status).toBe(200);
    await pool.execute("INSERT INTO hostinger_social_publish_jobs (id,task_id,platform,file_id,caption,title,run_at,status,external_id,url,finished_at,created_by) VALUES (?,?,'youtube',?,'c','Launch reel',UTC_TIMESTAMP(6),'published','vid1','https://www.youtube.com/watch?v=vid1',UTC_TIMESTAMP(6),?)", [randomUUID(), reel, randomUUID(), manager]);
    expect((await call(editor, 'social-refresh-analytics')).status).toBe(403);
    expect(requests).toHaveLength(0);
    replies = youtubeReplies();
    const refreshed = await call(manager, 'social-refresh-analytics');
    expect(refreshed.body).toEqual({ ready: true, platforms: [{ platform: 'youtube', ok: true, posts: 1, listed: 2 }] });
    expect(requests.map((u) => new URL(u).pathname)).toEqual(['/youtube/v3/channels', '/youtube/v3/channels', '/youtube/v3/playlistItems', '/youtube/v3/videos', '/v2/reports', '/youtube/v3/playlistItems']);
    const report = (await call(manager, 'social-reports')).body;
    expect(row(report, 'youtube')).toMatchObject({ published: 1, measuredPosts: 1, views: 1500, likes: 90, comments: null, shares: null, reach: null, followers: 5400, accountViews: 120000, accountPosts: 61 });
    expect(report.connected).toEqual(['youtube']);
    // Asking again straight away does not call the platform again.
    expect((await call(head, 'social-refresh-analytics')).body.platforms).toEqual([{ platform: 'youtube', ok: true, posts: 0, skipped: true }]);
    expect(requests).toHaveLength(6);
    expect((await call(editor, 'social-reports')).body.platforms.find((p: { platform: string }) => p.platform === 'youtube')).toMatchObject({ views: 1500, followers: null });
  });

  it('shows account and post analytics with platform and date filters, including posts made outside the CRM, and follower growth from the daily readings', async () => {
    expect((await call(editor, 'social-analytics')).status).toBe(403);
    const recent = (await call(manager, 'social-analytics')).body;
    expect(recent.ready).toBe(true);
    expect(recent.posts.map((p: { id: string }) => p.id)).toEqual(['vid1']);
    expect(recent.posts[0]).toMatchObject({ platform: 'youtube', title: 'Launch reel', fromCrm: true, views: 1500, likes: 90, comments: null, shares: null, reach: null });
    const wide = (await call(head, 'social-analytics', { platform: 'youtube', from: day(60), to: day(0) })).body;
    expect(wide.posts.map((p: { id: string; fromCrm: boolean }) => [p.id, p.fromCrm])).toEqual([['vid1', true], ['out1', false]]);
    expect(wide.platforms).toEqual([{ platform: 'youtube', posts: 2, views: 1800, reach: null, likes: 100, comments: 2, shares: null, followers: 5400, growth: null, growthSince: null }]);
    await pool.execute("INSERT INTO hostinger_social_account_analytics (platform,day,followers,views,posts,fetched_at) VALUES ('youtube',UTC_DATE() - INTERVAL 10 DAY,5000,100000,58,UTC_TIMESTAMP(6))");
    expect((await call(manager, 'social-analytics', { platform: 'youtube' })).body.platforms[0]).toMatchObject({ followers: 5400, growth: 400 });
    expect((await call(manager, 'social-analytics', { platform: 'facebook' })).body).toMatchObject({ posts: [], platforms: [{ platform: 'facebook', posts: 0, views: null, followers: null, growth: null }] });
    expect((await call(manager, 'social-analytics', { from: day(1), to: day(5) })).status).toBe(400);
    expect((await call(manager, 'social-analytics', { platform: 'tiktok' })).status).toBe(400);
    // A later reading updates the same posts instead of adding them again.
    await pool.execute('UPDATE hostinger_social_account_analytics SET fetched_at = fetched_at - INTERVAL 1 HOUR');
    replies = youtubeReplies();
    expect((await call(manager, 'social-refresh-analytics')).body.platforms).toEqual([{ platform: 'youtube', ok: true, posts: 1, listed: 2 }]);
    const [stored] = await pool.query<mysql.RowDataPacket[]>('SELECT COUNT(*) n FROM hostinger_social_platform_posts');
    expect(Number(stored[0]?.['n'])).toBe(2);
  });

  it('reports why a platform could not be read without passing on its reply, and keeps the last good figures', async () => {
    await pool.execute('UPDATE hostinger_social_account_analytics SET fetched_at = fetched_at - INTERVAL 1 HOUR');
    replies = [{ status: 401, json: { error: { message: 'secret provider text', errors: [{ reason: 'authError' }] } } }];
    const refreshed = await call(manager, 'social-refresh-analytics');
    expect(refreshed.body.platforms).toEqual([{ platform: 'youtube', ok: false, reason: 'auth', posts: 0 }]);
    expect(JSON.stringify(refreshed.body)).not.toContain('secret provider text');
    expect(row((await call(manager, 'social-reports')).body, 'youtube')).toMatchObject({ views: 1500, followers: 5400 });
  });
});
