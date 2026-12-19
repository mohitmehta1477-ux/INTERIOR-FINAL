/** Node-only automatic posting of approved social work.
 * A post is sent at most once: a job is marked "sending" before the platform is called, and a job whose
 * outcome is unknown stops at "needs_check" for a person to verify instead of being sent again. */
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { z } from 'zod';
import { withTransaction } from './transaction.mjs';
import { canTransition, publishingOn, CAROUSEL_MEDIA, THUMBNAIL_MEDIA, POST_FORMATS, VISIBILITIES, defaultFormat, formatProblem, shortProblem, videoShape, cleanTags, captionWithTags } from './social-rules.mjs';
import { socialPermissions as permissions, socialScope, socialTask, socialEvent, socialNotify, socialIso, socialSqlDate } from './social.mjs';
import { credentialsKeyReady, decryptCredentials } from './social-credentials.mjs';
import { socialFileBlob, socialFileSource } from './social-media.mjs';
import { noteSocialSync } from './social-connect.mjs';
import { PLATFORM_MEDIA, PlatformError, publishToPlatform, testPlatformConnection } from './social-platforms.mjs';

const SETTING = 'social_publishing';
const MAX_ATTEMPTS = 3;
const uuid = z.string().uuid();
const platform = z.enum(['instagram', 'youtube', 'facebook']);
const date = z.string().datetime({ offset: true });
const names = { instagram: 'Instagram', youtube: 'YouTube', facebook: 'Facebook' };
const digest = (token) => createHash('sha256').update(token).digest('hex');

async function enabled(c) {
  const [rows] = await c.execute('SELECT value FROM app_settings WHERE `key` = ?', [SETTING]);
  return publishingOn(rows[0]?.value);
}

/** A post's extra files (carousel), video thumbnail and tags; a post without any has no row. */
async function jobOptions(c, jobId) {
  const [rows] = await c.execute('SELECT extra_file_ids,thumbnail_file_id,tags FROM hostinger_social_publish_options WHERE job_id = ?', [jobId]);
  const row = rows[0];
  return { extraFileIds: row ? JSON.parse(row.extra_file_ids) : [], thumbnailFileId: row?.thumbnail_file_id ?? null, tags: row ? JSON.parse(row.tags) : [] };
}

/** A post's format (Short, Reel, text…), who can see it on YouTube and how far sending has got. Posts queued before
 * formats existed, or on a database without the table yet, have no row: their files decide the format. */
async function jobFormat(c, jobId) {
  try {
    const [rows] = await c.execute('SELECT format,visibility,stage FROM hostinger_social_publish_formats WHERE job_id = ?', [jobId]);
    return rows[0] ? { format: rows[0].format, visibility: rows[0].visibility, stage: rows[0].stage ?? null } : null;
  } catch (error) { if (error?.code === 'ER_NO_SUCH_TABLE') return null; throw error; }
}
async function noteStage(c, jobId, stage) {
  try { await c.execute('UPDATE hostinger_social_publish_formats SET stage = ? WHERE job_id = ?', [stage, jobId]); }
  catch (error) { if (error?.code !== 'ER_NO_SUCH_TABLE') throw error; }
}

/** The switch, the connected platforms and this task's queued posts, for anyone who can open the task. */
export async function socialPublishing(pool, token, input) {
  const { id } = z.object({ id: uuid }).strict().parse(input);
  const a = await socialScope(pool, token);
  const t = await socialTask(pool, a, id);
  const [accounts] = await pool.execute('SELECT platform,account_id FROM hostinger_social_accounts');
  const [extras]=await pool.execute('SELECT platform,account_id,account_name FROM ihe_channels');
  // The name and the Reconnect flag come from the sign-in connection; settings typed in by hand have neither.
  let links = [];
  try { [links] = await pool.execute('SELECT platform,account_name,needs_reconnect FROM hostinger_social_connections'); }
  catch (error) { if (error?.code !== 'ER_NO_SUCH_TABLE') throw error; }
  const [jobs] = await pool.execute('SELECT j.id,j.platform,j.status,j.run_at,j.attempts,j.failure,j.url,j.external_id,j.finished_at,j.caption,j.title,j.file_id,f.name file_name FROM hostinger_social_publish_jobs j LEFT JOIN hostinger_social_files f ON f.id=j.file_id WHERE j.task_id = ? ORDER BY j.created_at', [t.id]);
  const [files] = await pool.execute('SELECT id,name,mime FROM hostinger_social_files WHERE task_id = ?', [t.id]);
  const fileName = (id) => files.find((f) => f.id === id)?.name ?? 'File removed';
  const options = new Map();
  const formats = new Map();
  for (const j of jobs) { options.set(j.id, await jobOptions(pool, j.id)); formats.set(j.id, await jobFormat(pool, j.id)); }
  const mimeOf = (id) => files.find((f) => f.id === id)?.mime;
  const formatOf = (j) => formats.get(j.id)?.format ?? defaultFormat(j.platform, [j.file_id, ...options.get(j.id).extraFileIds].map(mimeOf).filter(Boolean));
  const canManage = permissions(a, t).publisher;
  return {
    enabled: await enabled(pool),
    canManage,
    // The log carries the platform's own words, so only the people who manage the task read it.
    log: canManage ? await publishLog(pool, t.id) : [],
    channels:canManage?[...accounts.map(r=>({platform:r.platform,id:r.account_id,name:links.find(l=>l.platform===r.platform)?.account_name||r.account_id})),...extras.map(r=>({platform:r.platform,id:r.account_id,name:r.account_name}))]:[],
    platforms: accounts.map((r) => r.platform),
    // Every platform the CRM can post to, connected or not, so the form can show each one's own state.
    accounts: Object.keys(names).map((name) => { const link = links.find((l) => l.platform === name); return { platform: name, connected: accounts.some((r) => r.platform === name), name: link?.account_name ?? null, needsReconnect: Boolean(link?.needs_reconnect) }; }),
    media: PLATFORM_MEDIA,
    carousel: CAROUSEL_MEDIA,
    thumbnails: THUMBNAIL_MEDIA,
    formats: POST_FORMATS,
    jobs: jobs.map((j) => ({ format: formatOf(j), visibility: formats.get(j.id)?.visibility ?? null, stage: j.status === 'sending' ? formats.get(j.id)?.stage ?? 'uploading' : null, externalId: j.external_id ?? null, extraFiles: options.get(j.id).extraFileIds.map(fileName), thumbnailName: options.get(j.id).thumbnailFileId ? fileName(options.get(j.id).thumbnailFileId) : null, tags: options.get(j.id).tags, platform: j.platform, status: j.status, runAt: socialIso(j.run_at), attempts: Number(j.attempts), failure: j.failure ?? null, url: j.url ?? null, finishedAt: socialIso(j.finished_at), caption: j.caption, title: j.title, fileId: j.file_id || null, fileName: j.file_name ?? null })),
  };
}

export async function setSocialPublishing(pool, token, input) {
  const d = z.object({ enabled: z.boolean() }).strict().parse(input);
  const a = await socialScope(pool, token);
  if (!a.superAdmin) throw new Error('permission-denied');
  if (d.enabled && !credentialsKeyReady()) throw new Error('social-encryption-required');
  await pool.execute('INSERT INTO app_settings (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = UTC_TIMESTAMP(6)', [SETTING, JSON.stringify({ enabled: d.enabled })]);
  return { enabled: d.enabled };
}

/** Super Admin only: a read-only call to the platform with the saved settings. */
export async function testSocialAccount(pool, token, input, deps) {
  const d = z.object({ platform }).strict().parse(input);
  const a = await socialScope(pool, token);
  if (!a.superAdmin) throw new Error('permission-denied');
  const [rows] = await pool.execute('SELECT encrypted_credentials FROM hostinger_social_accounts WHERE platform = ?', [d.platform]);
  if (!rows[0]) throw new Error('social-account-missing');
  const credentials = decryptCredentials(rows[0].encrypted_credentials);
  try {
    const { name } = await testPlatformConnection(d.platform, { fetch: deps.fetch, credentials });
    await noteSocialSync(pool, d.platform);
    return { ok: true, name };
  } catch (error) {
    if (error instanceof PlatformError) { await noteSocialSync(pool, d.platform, error.category); return { ok: false, reason: error.category }; }
    throw error;
  }
}

/** One line in the publishing log per attempt. Quiet on a database that has no log table yet. */
async function logAttempt(c, job, outcome, reason = null, detail = '') {
  try { await c.execute('INSERT INTO hostinger_social_publish_log (id,task_id,platform,attempt,outcome,reason,detail) VALUES (?,?,?,?,?,?,?)', [randomUUID(), job.task_id, job.platform, Number(job.attempts ?? 0), outcome, reason, detail ? detail.slice(0, 300) : null]); }
  catch (error) { if (error?.code !== 'ER_NO_SUCH_TABLE') throw error; }
}
async function publishLog(pool, taskId) {
  try {
    const [rows] = await pool.execute('SELECT platform,attempt,outcome,reason,detail,created_at FROM hostinger_social_publish_log WHERE task_id = ? ORDER BY created_at DESC LIMIT 40', [taskId]);
    return rows.map((r) => ({ platform: r.platform, attempt: Number(r.attempt), outcome: r.outcome, reason: r.reason ?? null, detail: r.detail ?? null, at: socialIso(r.created_at) }));
  } catch (error) { if (error?.code === 'ER_NO_SUCH_TABLE') return []; throw error; }
}

async function lockedJob(c, taskId, name) {
  const [rows] = await c.execute('SELECT * FROM hostinger_social_publish_jobs WHERE task_id = ? AND platform = ? FOR UPDATE', [taskId, name]);
  return rows[0] ?? null;
}

async function markPublished(c, taskId, name, url) {
  await c.execute("INSERT INTO hostinger_social_publications (id,task_id,platform,scheduled_at,published_at,url,status) VALUES (?,?,?,NULL,UTC_TIMESTAMP(6),?,'published') ON DUPLICATE KEY UPDATE published_at=VALUES(published_at),url=VALUES(url),status=VALUES(status)", [randomUUID(), taskId, name, url]);
  await c.execute("UPDATE hostinger_social_tasks SET status='published' WHERE id = ? AND status IN ('approved','scheduled')", [taskId]);
}

/** A manager queues one post for one platform, now or at a future time, in a chosen format: a stored file (none for a
 * Facebook text post), optionally with more files, a video thumbnail, tags and YouTube visibility. Each platform is its own job. */
export async function queueSocialPublish(pool, token, input) {
  const d = z.object({ id: uuid, platform, account:z.string().min(1).max(200).optional(), fileId: uuid.optional(), format: z.enum(['image', 'text', 'video', 'short', 'reel', 'multi_image', 'carousel', 'story']).optional(), youtube:z.object({category:z.string().regex(/^\d{1,4}$/).optional(),playlist:z.string().regex(/^[a-zA-Z0-9_-]{2,100}$/).optional(),kids:z.boolean()}).strict().optional(), visibility: z.enum(VISIBILITIES).optional(), caption: z.string().trim().max(2200).default(''), title: z.string().trim().max(100).default(''), runAt: date.optional(), extraFileIds: z.array(uuid).max(9).default([]), thumbnailFileId: uuid.optional(), tags: z.array(z.string().trim().min(1).max(60)).max(30).default([]) }).strict().parse(input);
  const tags = cleanTags(d.tags);
  if (tags.join(',').length > 480) throw new Error('social-tags-invalid');
  if (captionWithTags(d.platform, d.caption, tags).length > 2200) throw new Error('social-caption-too-long');
  if (d.runAt && new Date(d.runAt).getTime() < Date.now() - 60000) throw new Error('social-dates-invalid');
  return withTransaction(pool, async (c) => {
    const a = await socialScope(c, token);
    const t = await socialTask(c, a, d.id, true);
    if (!canTransition(t, 'schedule', permissions(a, t))) throw new Error('social-transition-refused');
    if (!await enabled(c)) throw new Error('social-publishing-off');
    const [accounts] = await c.execute('SELECT account_id FROM hostinger_social_accounts WHERE platform = ? FOR UPDATE', [d.platform]);
    if(d.account && accounts[0]?.account_id!==d.account){
      const [extra]=await c.execute('SELECT account_id FROM ihe_channels WHERE platform=? AND account_id=? FOR UPDATE',[d.platform,d.account]);
      if(!extra[0])throw new Error('social-account-missing');
    }
    if (!accounts[0]) throw new Error('social-account-missing');
    const wanted = [...(d.fileId ? [d.fileId] : []), ...d.extraFileIds, ...(d.thumbnailFileId ? [d.thumbnailFileId] : [])];
    if (new Set(wanted).size !== wanted.length) throw new Error('social-carousel-unsupported');
    if (!d.fileId && d.extraFileIds.length) throw new Error('social-format-files');
    const [files] = wanted.length ? await c.execute(`SELECT id,mime FROM hostinger_social_files WHERE task_id = ? AND id IN (${wanted.map(() => '?').join(',')})`, [t.id, ...wanted]) : [[]];
    const mime = (id) => files.find((f) => f.id === id)?.mime ?? null;
    if (d.fileId && !PLATFORM_MEDIA[d.platform].includes(mime(d.fileId))) throw new Error('social-media-unsupported');
    if (d.extraFileIds.some((id) => !mime(id))) throw new Error('social-carousel-unsupported');
    if (d.thumbnailFileId && !mime(d.thumbnailFileId)) throw new Error('social-thumbnail-unsupported');
    const mimes = (d.fileId ? [d.fileId, ...d.extraFileIds] : []).map(mime);
    const format = d.format ?? defaultFormat(d.platform, mimes);
    const problem = formatProblem(d.platform, format, mimes, d.thumbnailFileId ? mime(d.thumbnailFileId) : null, captionWithTags(d.platform, d.caption, tags));
    if (problem) throw new Error(problem);
    if ((d.youtube || d.visibility) && d.platform !== 'youtube') throw new Error('social-format-unsupported');
    if (format === 'short') {
      // YouTube makes the final call; a video that is clearly too long or lying on its side is refused here already.
      const source = await socialFileSource(c, d.fileId, t.id);
      const short = shortProblem(source ? await videoShape(await socialFileBlob(source)) : null);
      if (short) throw new Error(short);
    }
    const [published] = await c.execute("SELECT id FROM hostinger_social_publications WHERE task_id = ? AND platform = ? AND status = 'published'", [t.id, d.platform]);
    if (published[0]) throw new Error('social-already-published');
    const job = await lockedJob(c, t.id, d.platform);
    if (job && !['pending', 'failed', 'cancelled'].includes(job.status)) throw new Error(job.status === 'needs_check' ? 'social-publish-check-first' : 'social-publish-in-progress');
    const runAt = socialSqlDate(d.runAt ?? new Date().toISOString());
    const jobId = job?.id ?? randomUUID();
    const title = d.title || String(t.title).slice(0, 100);
    if (job) await c.execute("UPDATE hostinger_social_publish_jobs SET file_id=?,caption=?,title=?,run_at=?,status='pending',attempts=0,failure=NULL,claimed_at=NULL,finished_at=NULL,created_by=? WHERE id = ?", [d.fileId ?? '', d.caption, title, runAt, a.id, job.id]);
    else await c.execute('INSERT INTO hostinger_social_publish_jobs (id,task_id,platform,file_id,caption,title,run_at,created_by) VALUES (?,?,?,?,?,?,?,?)', [jobId, t.id, d.platform, d.fileId ?? '', d.caption, title, runAt, a.id]);
    await c.execute('DELETE FROM hostinger_social_publish_options WHERE job_id = ?', [jobId]);
    if (d.extraFileIds.length || d.thumbnailFileId || tags.length) await c.execute('INSERT INTO hostinger_social_publish_options (job_id,extra_file_ids,thumbnail_file_id,tags) VALUES (?,?,?,?)', [jobId, JSON.stringify(d.extraFileIds), d.thumbnailFileId ?? null, JSON.stringify(tags)]);
    await c.execute('INSERT INTO ihe_post_settings(job_id,settings) VALUES (?,?) ON DUPLICATE KEY UPDATE settings=VALUES(settings)',[jobId,JSON.stringify({account:d.account??accounts[0].account_id,youtube:d.youtube})]);
    await c.execute('INSERT INTO hostinger_social_publish_formats (job_id,format,visibility,stage) VALUES (?,?,?,NULL) ON DUPLICATE KEY UPDATE format=VALUES(format),visibility=VALUES(visibility),stage=NULL', [jobId, format, d.platform === 'youtube' ? d.visibility ?? 'public' : null]);
    await c.execute("INSERT INTO hostinger_social_publications (id,task_id,platform,scheduled_at,published_at,url,status) VALUES (?,?,?,?,NULL,NULL,'scheduled') ON DUPLICATE KEY UPDATE scheduled_at=VALUES(scheduled_at),published_at=NULL,url=NULL,status='scheduled'", [randomUUID(), t.id, d.platform, runAt]);
    await c.execute("UPDATE hostinger_social_tasks SET status='scheduled' WHERE id = ? AND status = 'approved'", [t.id]);
    await socialEvent(c, a, t.id, 'auto_post_queued', `${names[d.platform]} · ${d.runAt ? new Date(d.runAt).toISOString() : 'as soon as possible'}`);
    return { ok: true };
  });
}

/** Cancels a post that has not been sent (waiting or failed). The row stays as "cancelled" so the platform's history is kept. */
export async function cancelSocialPublish(pool, token, input) {
  const d = z.object({ id: uuid, platform }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await socialScope(c, token);
    const t = await socialTask(c, a, d.id, true);
    if (!permissions(a, t).publisher) throw new Error('permission-denied');
    const job = await lockedJob(c, t.id, d.platform);
    if (!job) throw new Error('record-not-found');
    if (!['pending', 'failed'].includes(job.status)) throw new Error(job.status === 'needs_check' ? 'social-publish-check-first' : 'social-publish-in-progress');
    await c.execute("UPDATE hostinger_social_publish_jobs SET status='cancelled',claimed_at=NULL,finished_at=UTC_TIMESTAMP(6) WHERE id = ?", [job.id]);
    await c.execute("DELETE FROM hostinger_social_publications WHERE task_id = ? AND platform = ? AND status = 'scheduled'", [t.id, d.platform]);
    const [waiting] = await c.execute("SELECT id FROM hostinger_social_publications WHERE task_id = ? AND status = 'scheduled'", [t.id]);
    if (!waiting.length) await c.execute("UPDATE hostinger_social_tasks SET status='approved' WHERE id = ? AND status = 'scheduled'", [t.id]);
    await socialEvent(c, a, t.id, 'auto_post_cancelled', names[d.platform]);
    return { ok: true };
  });
}

/**
 * Removes a wrong entry for one platform from a task: the scheduled or published record, its title, caption and keywords,
 * and the queued post behind it, so the platform can be used again. A post that is live on the platform itself is not
 * touched; it has to be removed there. Manager of the task only, and never while a post is being sent.
 */
export async function deleteSocialPublication(pool, token, input) {
  const d = z.object({ id: uuid, platform }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await socialScope(c, token);
    const t = await socialTask(c, a, d.id, true);
    if (!permissions(a, t).publisher) throw new Error('permission-denied');
    if (!['approved', 'scheduled', 'published'].includes(t.status)) throw new Error('social-transition-refused');
    // A database without automatic posting has no queued post to look for.
    let job = null;
    try { job = await lockedJob(c, t.id, d.platform); } catch (error) { if (error?.code !== 'ER_NO_SUCH_TABLE') throw error; }
    if (job && ['sending', 'needs_check'].includes(job.status)) throw new Error(job.status === 'needs_check' ? 'social-publish-check-first' : 'social-publish-in-progress');
    const [gone] = await c.execute('DELETE FROM hostinger_social_publications WHERE task_id = ? AND platform = ?', [t.id, d.platform]);
    if (!gone.affectedRows && !job) throw new Error('record-not-found');
    const quiet = async (sql, values) => { try { await c.execute(sql, values); } catch (error) { if (error?.code !== 'ER_NO_SUCH_TABLE') throw error; } };
    if (job) {
      await quiet('DELETE FROM hostinger_social_publish_options WHERE job_id = ?', [job.id]);
      await quiet('DELETE FROM ihe_post_settings WHERE job_id = ?', [job.id]);
      await quiet('DELETE FROM hostinger_social_publish_formats WHERE job_id = ?', [job.id]);
      await c.execute('DELETE FROM hostinger_social_publish_jobs WHERE id = ?', [job.id]);
    }
    await quiet('DELETE FROM hostinger_social_publication_text WHERE task_id = ? AND platform = ?', [t.id, d.platform]);
    // The task falls back to what its remaining entries say.
    const [left] = await c.execute('SELECT status FROM hostinger_social_publications WHERE task_id = ?', [t.id]);
    const next = left.some((p) => p.status === 'published') ? 'published' : left.length ? 'scheduled' : 'approved';
    await c.execute('UPDATE hostinger_social_tasks SET status = ? WHERE id = ?', [next, t.id]);
    await socialEvent(c, a, t.id, 'post_entry_deleted', names[d.platform]);
    return { ok: true, status: next };
  });
}

/** Sends a failed post again, exactly as it was queued. Only that platform is touched: posts already published elsewhere stay as they are. */
export async function retrySocialPublish(pool, token, input) {
  const d = z.object({ id: uuid, platform }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await socialScope(c, token);
    const t = await socialTask(c, a, d.id, true);
    if (!permissions(a, t).publisher) throw new Error('permission-denied');
    if (!canTransition(t, 'schedule', permissions(a, t))) throw new Error('social-transition-refused');
    if (!await enabled(c)) throw new Error('social-publishing-off');
    const [accounts] = await c.execute('SELECT platform FROM hostinger_social_accounts WHERE platform = ?', [d.platform]);
    if (!accounts[0]) throw new Error('social-account-missing');
    const [published] = await c.execute("SELECT id FROM hostinger_social_publications WHERE task_id = ? AND platform = ? AND status = 'published'", [t.id, d.platform]);
    if (published[0]) throw new Error('social-already-published');
    const job = await lockedJob(c, t.id, d.platform);
    if (!job) throw new Error('record-not-found');
    if (job.status !== 'failed') throw new Error(job.status === 'needs_check' ? 'social-publish-check-first' : job.status === 'published' ? 'social-already-published' : 'social-publish-in-progress');
    await c.execute("UPDATE hostinger_social_publish_jobs SET status='pending',attempts=0,failure=NULL,claimed_at=NULL,finished_at=NULL,run_at=UTC_TIMESTAMP(6) WHERE id = ?", [job.id]);
    await noteStage(c, job.id, null);
    await c.execute("INSERT INTO hostinger_social_publications (id,task_id,platform,scheduled_at,published_at,url,status) VALUES (?,?,?,UTC_TIMESTAMP(6),NULL,NULL,'scheduled') ON DUPLICATE KEY UPDATE scheduled_at=VALUES(scheduled_at),status='scheduled'", [randomUUID(), t.id, d.platform]);
    await c.execute("UPDATE hostinger_social_tasks SET status='scheduled' WHERE id = ? AND status = 'approved'", [t.id]);
    await socialEvent(c, a, t.id, 'auto_post_retry', `${names[d.platform]} · sent again after a failure`);
    return { ok: true };
  });
}

/** After a person has looked at the platform: record the real link, or allow one more attempt. */
export async function resolveSocialPublish(pool, token, input) {
  const d = z.object({ id: uuid, platform, outcome: z.enum(['published', 'not_published']), url: z.string().url().max(2000).optional() }).strict().parse(input);
  if (d.outcome === 'published' && (!d.url || new URL(d.url).protocol !== 'https:')) throw new Error('social-publication-required');
  return withTransaction(pool, async (c) => {
    const a = await socialScope(c, token);
    const t = await socialTask(c, a, d.id, true);
    if (!permissions(a, t).publisher) throw new Error('permission-denied');
    const job = await lockedJob(c, t.id, d.platform);
    if (!job || job.status !== 'needs_check') throw new Error('social-transition-refused');
    if (d.outcome === 'published') {
      await c.execute("UPDATE hostinger_social_publish_jobs SET status='published',url=?,failure=NULL,finished_at=UTC_TIMESTAMP(6) WHERE id = ?", [d.url, job.id]);
      await markPublished(c, t.id, d.platform, d.url);
      await socialEvent(c, a, t.id, 'auto_post_confirmed', `${names[d.platform]} · ${d.url}`);
    } else {
      await c.execute("UPDATE hostinger_social_publish_jobs SET status='pending',attempts=0,failure=NULL,claimed_at=NULL,run_at=UTC_TIMESTAMP(6) WHERE id = ?", [job.id]);
      await socialEvent(c, a, t.id, 'auto_post_retry', `${names[d.platform]} · confirmed not published`);
    }
    return { ok: true };
  });
}

/** Instagram downloads the media itself, so it gets a link that works for two hours and names nothing. */
export async function publicSocialMedia(pool, token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [rows] = await pool.execute('SELECT l.file_id FROM hostinger_social_media_links l WHERE l.token_hash = ? AND l.expires_at > UTC_TIMESTAMP(6)', [digest(token)]);
  if (!rows[0]) return null;
  // The reply is streamed from private storage; the link names nothing and the file gets a neutral name.
  const source = await socialFileSource(pool, rows[0].file_id);
  return source ? { ...source, name: 'media' } : null;
}

async function stop(c, job, status, failure, action, detail = '') {
  await c.execute('UPDATE hostinger_social_publish_jobs SET status=?,failure=?,finished_at=UTC_TIMESTAMP(6) WHERE id = ?', [status, failure, job.id]);
  await logAttempt(c, job, status, failure, detail);
  await c.execute('INSERT INTO hostinger_social_events (id,task_id,actor_id,action,note) VALUES (?,?,?,?,?)', [randomUUID(), job.task_id, job.created_by, action, `${names[job.platform]} · ${failure}`]);
  await socialNotify(c, job.created_by, status === 'needs_check' ? 'Social post needs a manual check' : 'Social post was not published', `${names[job.platform]}: ${failure.replaceAll('-', ' ')}`);
}

/** Jobs left "sending" by a crash or a lost reply are never retried on their own. */
async function parkStaleJobs(pool) {
  await withTransaction(pool, async (c) => {
    const [stale] = await c.execute("SELECT id,task_id,platform,created_by FROM hostinger_social_publish_jobs WHERE status='sending' AND claimed_at < TIMESTAMPADD(MINUTE,-20,UTC_TIMESTAMP(6)) FOR UPDATE SKIP LOCKED");
    for (const job of stale) await stop(c, job, 'needs_check', 'outcome-unknown', 'auto_post_needs_check');
  });
}

/** Takes the next due job and marks it "sending" in one transaction, so two processes never send the same post. */
async function claim(pool, deps) {
  return withTransaction(pool, async (c) => {
    const [rows] = await c.execute("SELECT * FROM hostinger_social_publish_jobs WHERE status='pending' AND run_at <= UTC_TIMESTAMP(6) ORDER BY run_at LIMIT 1 FOR UPDATE SKIP LOCKED");
    const job = rows[0];
    if (!job) return null;
    const refuse = async (failure) => { await stop(c, job, 'failed', failure, 'auto_post_failed'); return { job, ready: false }; };
    const [tasks] = await c.execute('SELECT assignee_id,status,category FROM hostinger_social_tasks WHERE id = ?', [job.task_id]);
    const task = tasks[0];
    if (!task || !['approved', 'scheduled', 'published'].includes(task.status)) return refuse('task-not-ready');
    const [targets]=await c.execute('SELECT settings FROM ihe_post_settings WHERE job_id=?',[job.id]);
    const settings=JSON.parse(targets[0]?.settings??'{}');
    if(!settings.account)return refuse('account-missing');
    const [accounts]=await c.execute('SELECT encrypted_credentials FROM hostinger_social_accounts WHERE platform=? AND account_id=? UNION ALL SELECT encrypted_credentials FROM ihe_channels WHERE platform=? AND account_id=?',[job.platform,settings.account,job.platform,settings.account]);
    if (!accounts[0]) return refuse('account-missing');
    const options = await jobOptions(c, job.id);
    const stored = new Map();
    for (const id of [...(job.file_id ? [job.file_id] : []), ...options.extraFileIds, ...(options.thumbnailFileId ? [options.thumbnailFileId] : [])]) {
      const source = await socialFileSource(c, id, job.task_id);
      if (!source) return refuse('file-missing');
      // Large files are handed over as a Blob backed by the file on disk, so sending streams them instead of loading them.
      stored.set(id, { name: source.name, mime: source.mime, size: source.size, blob: await socialFileBlob(source) });
    }
    let credentials;
    try { credentials = decryptCredentials(accounts[0].encrypted_credentials, deps.env); } catch { return refuse('credentials-unreadable'); }
    await c.execute("UPDATE hostinger_social_publish_jobs SET status='sending',claimed_at=UTC_TIMESTAMP(6),attempts=attempts+1 WHERE id = ?", [job.id]);

    const chosen = await jobFormat(c, job.id);
    await noteStage(c, job.id, 'uploading');
    // Instagram downloads every file itself, so each one gets its own two-hour link.
    const links = [];
    const media = async (id) => {
      const file = stored.get(id);
      if (job.platform !== 'instagram') return { file, mediaUrl: null };
      const token = randomBytes(32).toString('base64url');
      links.push(digest(token));
      await c.execute('INSERT INTO hostinger_social_media_links (token_hash,file_id,expires_at) VALUES (?,?,TIMESTAMPADD(HOUR,2,UTC_TIMESTAMP(6)))', [digest(token), id]);
      return { file, mediaUrl: `${deps.origin}/api/public/hostinger-social-media/${token}/${file.mime === 'video/mp4' ? 'media.mp4' : 'media.jpg'}` };
    };
    // A Facebook text post has no file.
    const main = job.file_id ? await media(job.file_id) : { file: null, mediaUrl: null };
    const extras = [];
    for (const id of options.extraFileIds) extras.push(await media(id));
    const thumbnail = options.thumbnailFileId ? await media(options.thumbnailFileId) : null;
    return { job: { ...job, attempts: Number(job.attempts) + 1 }, youtube:settings.youtube??{}, ready: true, task, credentials, links, file: main.file, mediaUrl: main.mediaUrl, extras, thumbnail, tags: options.tags, format: chosen?.format, visibility: chosen?.visibility ?? undefined };
  });
}

async function record(pool, claimed, outcome) {
  const { job, task, links } = claimed;
  await withTransaction(pool, async (c) => {
    for (const hash of links) await c.execute('DELETE FROM hostinger_social_media_links WHERE token_hash = ?', [hash]);
    const [rows] = await c.execute('SELECT status FROM hostinger_social_publish_jobs WHERE id = ? FOR UPDATE', [job.id]);
    if (rows[0]?.status !== 'sending') return;
    if (outcome.result) {
      const { externalId, url, thumbnailFailed } = outcome.result;
      await c.execute("UPDATE hostinger_social_publish_jobs SET status='published',external_id=?,url=?,failure=NULL,finished_at=UTC_TIMESTAMP(6) WHERE id = ?", [externalId, url, job.id]);
      await markPublished(c, job.task_id, job.platform, url);
      await logAttempt(c, job, 'published', null, externalId ? `Post ID ${externalId}` : '');
      await c.execute('INSERT INTO hostinger_social_events (id,task_id,actor_id,action,note) VALUES (?,?,?,?,?)', [randomUUID(), job.task_id, job.created_by, 'auto_published', `${names[job.platform]}${url ? ` · ${url}` : ''}${outcome.result.playlistFailed ? ' · playlist addition failed' : ''}${thumbnailFailed ? ' · thumbnail was not accepted' : ''}`]);
      for (const user of new Set([job.created_by, task.assignee_id])) await socialNotify(c, user, 'Social post published', `${names[job.platform]}: ${job.title}`);
      return;
    }
    const { category, posted, detail } = outcome;
    if (posted === 'unknown') { await stop(c, job, 'needs_check', 'outcome-unknown', 'auto_post_needs_check', detail); return; }
    if (['rate-limit', 'network'].includes(category) && job.attempts < MAX_ATTEMPTS) {
      await c.execute("UPDATE hostinger_social_publish_jobs SET status='pending',failure=?,run_at=TIMESTAMPADD(MINUTE,15,UTC_TIMESTAMP(6)) WHERE id = ?", [category, job.id]);
      await logAttempt(c, job, 'retry', category, detail);
      return;
    }
    await stop(c, job, 'failed', category, 'auto_post_failed', detail);
  });
}

async function drain(pool, deps) {
  const totals = { enabled: false, published: 0, failed: 0 };
  await parkStaleJobs(pool);
  await pool.execute('DELETE FROM hostinger_social_media_links WHERE expires_at < UTC_TIMESTAMP(6)');
  if (!await enabled(pool) || !credentialsKeyReady(deps.env)) return totals;
  totals.enabled = true;
  for (let i = 0; i < (deps.limit ?? 5); i += 1) {
    const claimed = await claim(pool, deps);
    if (!claimed) break;
    if (!claimed.ready) { totals.failed += 1; continue; }
    let outcome;
    try {
      outcome = { result: await publishToPlatform(claimed.job.platform, { fetch: deps.fetch, credentials: claimed.credentials, youtube:claimed.youtube, file: claimed.file, caption: claimed.job.caption, title: claimed.job.title, mediaUrl: claimed.mediaUrl, extras: claimed.extras, thumbnail: claimed.thumbnail, tags: claimed.tags, ...(claimed.format ? { format: claimed.format } : {}), ...(claimed.visibility ? { visibility: claimed.visibility } : {}), onStage: (stage) => noteStage(pool, claimed.job.id, stage), ...(deps.pollMs === undefined ? {} : { pollMs: deps.pollMs }) }) };
    } catch (error) {
      // Anything that is not a clear platform answer is treated as "may have been posted".
      outcome = error instanceof PlatformError ? { category: error.category, posted: error.posted, detail: error.detail } : { category: 'refused', posted: 'unknown', detail: '' };
      console.error('hostinger social publishing:', claimed.job.platform, outcome.category, outcome.posted === 'unknown' ? 'outcome-unknown' : 'not-posted');
    }
    await record(pool, claimed, outcome);
    // The status line follows real use: a post that went out is a good contact, a rejected sign-in asks for Reconnect.
    if (outcome.result) await noteSocialSync(pool, claimed.job.platform); else if (outcome.category === 'auth' || outcome.category === 'permission') await noteSocialSync(pool, claimed.job.platform, outcome.category);
    if (outcome.result) totals.published += 1; else totals.failed += 1;
  }
  return totals;
}

/** Runs due posts. deps: { fetch, origin, env?, limit?, pollMs? }. Quiet until the tables are imported. */
export async function drainSocialPublishing(pool, deps) {
  try { return await drain(pool, { env: process.env, ...deps }); }
  catch (error) {
    if (error?.code === 'ER_NO_SUCH_TABLE') return { enabled: false, published: 0, failed: 0, tablesMissing: true };
    throw error;
  }
}
