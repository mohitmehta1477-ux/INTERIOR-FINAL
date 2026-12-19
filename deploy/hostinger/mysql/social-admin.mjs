/** Node-only: Super Admin data management for Social Media & Marketing. Removes wrong, demo or test records from the CRM
 * only: nothing here calls YouTube, Facebook, Instagram, Meta Ads or Google Ads, so a live post or ad is never touched,
 * and Lead Desk leads and employee accounts stay. Every removal is checked first (a running campaign or a post that is
 * waiting or being sent must be stopped), runs in one transaction per task and writes an audit entry.
 * Targets, dashboards and reports are counted from the remaining rows, so they follow by themselves. */
import {archive} from './studio-bin.mjs';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withTransaction } from './transaction.mjs';
import { socialIso, socialScope } from './social.mjs';
import { deleteSocialFile } from './social-media.mjs';
import { deleteSocialPublication } from './social-publishing.mjs';
import { removePart, removeStored } from './social-storage.mjs';

const uuid = z.string().uuid();
const MAX = 200;
const ids = z.array(uuid).min(1).max(MAX).transform((list) => [...new Set(list)]);
const confirmed = z.literal('DELETE');
const missing = (error) => error?.code === 'ER_NO_SUCH_TABLE';
/** A table from a later import that this database does not have yet simply holds nothing. */
async function quiet(c, sql, values = []) { try { const [rows] = await c.execute(sql, values); return rows; } catch (error) { if (missing(error)) return []; throw error; } }
const marks = (list) => list.map(() => '?').join(',');
const sql = (v) => v.toISOString().slice(0, 23).replace('T', ' ');
/** Campaign stages in which the ad is running at the platform or being sent there. */
export const CAMPAIGN_BUSY = ['active', 'launching'];
/** Queued posts that are waiting, being sent, or whose outcome nobody has checked yet. */
export const JOB_BUSY = ['pending', 'sending', 'needs_check'];
/** Why a task cannot be removed yet, or null. */
export const taskDeleteBlock = ({ campaignStatus, busyJobs }) => (CAMPAIGN_BUSY.includes(campaignStatus ?? '') ? 'campaign-running' : busyJobs > 0 ? 'publishing-in-progress' : null);
export const BLOCK_TEXT = {
  'budget-pending': 'Resolve the pending budget request before deleting the campaign.',
  'campaign-running': 'Its ad campaign is running. Pause it first.',
  'publishing-in-progress': 'A post is waiting, being sent or needs a manual check. Cancel or resolve it first.',
  'record-not-found': 'Already removed.',
};

async function superAdmin(c, token) {
  const a = await socialScope(c, token);
  if (!a.superAdmin) throw new Error('permission-denied');
  return a;
}
async function audit(c, a, type, id, label, action, detail) {
  await c.execute('INSERT INTO audit_logs (id, actor_id, entity_type, entity_id, entity_label, action, field_name, new_value) VALUES (?,?,?,?,?,?,?,?)', [randomUUID(), a.id, type, id, label, action, 'removed', JSON.stringify(detail)]);
}

/** Everything the Super Admin can pick for removal, with what holds each record back. input: { month?: 'YYYY-MM' } (deadline month, India time). */
export async function socialAdminData(pool, token, input) {
  const d = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional() }).strict().parse(input ?? {});
  await superAdmin(pool, token);
  const range = d.month ? [new Date(Date.parse(`${d.month}-01T00:00:00+05:30`)), new Date(Date.UTC(Number(d.month.slice(0, 4)), Number(d.month.slice(5, 7)), 1) - 330 * 60000)] : null;
  const [tasks] = await pool.execute(`SELECT t.id,t.title,t.category,t.status,t.deadline,t.created_at,p.full_name assignee,
    (SELECT COUNT(*) FROM hostinger_social_files f WHERE f.task_id=t.id) files,
    (SELECT COUNT(*) FROM hostinger_social_publications b WHERE b.task_id=t.id) posts
    FROM hostinger_social_tasks t LEFT JOIN profiles p ON p.id=t.assignee_id${range ? ' WHERE t.deadline >= ? AND t.deadline < ?' : ''} ORDER BY t.created_at DESC LIMIT 1000`, range ? range.map(sql) : []);
  const taskIds = tasks.map((t) => t.id);
  const inTasks = taskIds.length ? `IN (${marks(taskIds)})` : 'IN (NULL)';
  const types = await quiet(pool, `SELECT task_id,work_type FROM hostinger_social_task_types WHERE task_id ${inTasks}`, taskIds);
  const campaigns = await quiet(pool, `SELECT task_id,status,provider,name FROM hostinger_ads_campaigns WHERE task_id ${inTasks}`, taskIds);
  const jobs = await quiet(pool, `SELECT task_id,COUNT(*) n FROM hostinger_social_publish_jobs WHERE status IN (${marks(JOB_BUSY)}) AND task_id ${inTasks} GROUP BY task_id`, [...JOB_BUSY, ...taskIds]);
  const [posts] = await pool.execute(`SELECT b.task_id,b.platform,b.status,b.url,b.published_at,b.scheduled_at,t.title FROM hostinger_social_publications b JOIN hostinger_social_tasks t ON t.id=b.task_id WHERE b.task_id ${inTasks} ORDER BY COALESCE(b.published_at,b.scheduled_at) DESC LIMIT 1000`, taskIds);
  return {
    tasks: tasks.map((t) => {
      const campaign = campaigns.find((k) => k.task_id === t.id);
      const block = taskDeleteBlock({ campaignStatus: campaign?.status, busyJobs: Number(jobs.find((j) => j.task_id === t.id)?.n ?? 0) });
      return { id: t.id, title: t.title, category: t.category, workType: types.find((x) => x.task_id === t.id)?.work_type ?? 'other', status: t.status, deadline: socialIso(t.deadline), createdAt: socialIso(t.created_at), assignee: t.assignee ?? null, files: Number(t.files), posts: Number(t.posts), campaign: campaign ? { provider: campaign.provider, name: campaign.name, status: campaign.status } : null, block, blockText: block ? BLOCK_TEXT[block] : null };
    }),
    publications: posts.map((b) => ({ taskId: b.task_id, platform: b.platform, status: b.status, url: b.url ?? null, at: socialIso(b.published_at ?? b.scheduled_at), title: b.title })),
  };
}

/** One task and every CRM record that hangs off it, or the reason it stays. Runs inside the caller's transaction. */
async function removeTask(c, a, id) {
  const [rows] = await c.execute('SELECT id,title,status,category,assignee_id,deadline FROM hostinger_social_tasks WHERE id = ? FOR UPDATE', [id]);
  const t = rows[0];
  if (!t) return { block: 'record-not-found', title: '' };
  const campaign = (await quiet(c, 'SELECT id,status,provider,name,external FROM hostinger_ads_campaigns WHERE task_id = ? FOR UPDATE', [id]))[0] ?? null;
  const jobs = await quiet(c, 'SELECT id,status FROM hostinger_social_publish_jobs WHERE task_id = ? FOR UPDATE', [id]);
  const block = taskDeleteBlock({ campaignStatus: campaign?.status, busyJobs: jobs.filter((j) => JOB_BUSY.includes(j.status)).length });
  if (block) return { block, title: t.title };
  if (campaign) {
    const pending = await quiet(c, "SELECT id FROM hostinger_ads_budget_requests WHERE campaign_id=? AND status='pending' FOR UPDATE", [campaign.id]);
    if (pending.length) return { block: 'budget-pending', title: t.title };
  }
  const [files] = await c.execute('SELECT id FROM hostinger_social_files WHERE task_id = ?', [id]);
  const fileIds = files.map((f) => f.id), jobIds = jobs.map((j) => j.id);
  const uploads = await quiet(c, "SELECT id FROM hostinger_social_uploads WHERE task_id = ? AND status = 'uploading'", [id]);
  const [posts] = await c.execute('SELECT platform,status FROM hostinger_social_publications WHERE task_id = ?', [id]);
  await archive(c,'task',t.title,id);
  if (jobIds.length) for (const table of ['ihe_post_settings','hostinger_social_publish_options', 'hostinger_social_publish_formats']) await quiet(c, `DELETE FROM ${table} WHERE job_id IN (${marks(jobIds)})`, jobIds);
  if (fileIds.length) for (const table of ['hostinger_social_file_store', 'hostinger_social_file_meta', 'hostinger_social_media_links']) await quiet(c, `DELETE FROM ${table} WHERE file_id IN (${marks(fileIds)})`, fileIds);
  if (campaign) {
    const remote = campaign.external ? JSON.parse(campaign.external) : null;
    const key = campaign.provider === 'meta' ? remote?.campaignId : remote?.campaign?.split('/').at(-1);
    if (key && remote?.accountId) {
      const values = [campaign.provider, remote.accountId, String(key)];
      await c.execute('INSERT INTO hostinger_ads_exclusions (provider,account_id,external_id) VALUES (?,?,?) ON DUPLICATE KEY UPDATE removed_at=UTC_TIMESTAMP(6)', values);
      const [aliases] = await c.execute('SELECT id FROM hostinger_ads_external_campaigns WHERE provider=? AND account_id=? AND external_id=? FOR UPDATE', values);
      for (const alias of aliases) {
        await c.execute('DELETE FROM hostinger_ads_metrics WHERE campaign_id=?', [alias.id]);
        await c.execute('DELETE FROM hostinger_ads_external_campaigns WHERE id=?', [alias.id]);
      }
    }
    await quiet(c, 'DELETE FROM hostinger_ads_metrics WHERE campaign_id = ?', [campaign.id]);
    await quiet(c, 'DELETE FROM hostinger_ads_budget_requests WHERE campaign_id = ?', [campaign.id]);
    // Retain provider lead IDs as deduplication keys. Removed campaigns are excluded from reports by join.
    // The original leads and source attribution stay in Lead Desk.
    await quiet(c, 'DELETE FROM hostinger_ads_campaigns WHERE id = ?', [campaign.id]);
  }
  for (const table of ['ihe_public_points','hostinger_social_publish_jobs', 'hostinger_social_publish_log', 'hostinger_social_publication_text', 'hostinger_social_post_analytics', 'hostinger_social_publications', 'hostinger_social_subtasks', 'hostinger_social_time_entries', 'hostinger_social_deadline_requests', 'hostinger_social_uploads', 'hostinger_social_files', 'hostinger_social_task_types', 'hostinger_social_events'])
    await quiet(c, `DELETE FROM ${table} WHERE task_id = ?`, [id]);
  await quiet(c, 'DELETE FROM hostinger_social_reminders WHERE ref = ?', [id]);
  // Work that waited on this task is free to start; it is not removed.
  await quiet(c, 'UPDATE hostinger_social_task_extras SET blocked_by = NULL WHERE blocked_by = ?', [id]);
  await quiet(c, 'DELETE FROM hostinger_social_task_extras WHERE task_id = ?', [id]);
  await c.execute('DELETE FROM hostinger_social_tasks WHERE id = ?', [id]);
  await audit(c, a, 'social_task', id, t.title, 'delete', { status: t.status, category: t.category, assigneeId: t.assignee_id, files: fileIds.length, posts: posts.map((p) => `${p.platform}:${p.status}`), campaign: campaign ? `${campaign.provider}:${campaign.status}` : null, livePostsUntouched: true });
  return { block: null, title: t.title, keys: [], parts: uploads.map((u) => u.id) };
}

/** Super Admin: remove one or many tasks (a month's plan is its tasks). Each task is all-or-nothing; a task that is held
 * back is reported with its reason and the others still go. input: { ids, confirm: 'DELETE' }. */
export async function deleteSocialTasks(pool, token, input) {
  const d = z.object({ ids, confirm: confirmed }).strict().parse(input);
  await superAdmin(pool, token);
  const deleted = [], refused = [];
  for (const id of d.ids) {
    const done = await withTransaction(pool, async (c) => removeTask(c, await superAdmin(c, token), id));
    if (done.block) { refused.push({ id, title: done.title, reason: done.block, text: BLOCK_TEXT[done.block] }); continue; }
    deleted.push(id);
    // The bytes go only after the database has let go of the files.
    for (const key of done.keys) await removeStored(key);
    for (const part of done.parts) await removePart(part);
  }
  return { deleted, refused };
}

async function each(items, run, name) {
  const deleted = [], refused = [];
  for (const item of items) {
    try { await run(item); deleted.push(name(item)); } catch (error) {
      const code = error instanceof Error ? error.message : '';
      if (!/^[a-z-]+$/.test(code)) throw error;
      refused.push({ id: name(item), reason: code });
    }
  }
  return { deleted, refused };
}

/** Super Admin: remove wrong publishing records in one go. Each goes through the ordinary delete (a post being sent is
 * refused; the post on the platform itself is not touched) and is written to the audit log. */
export async function deleteSocialPublications(pool, token, input) {
  const d = z.object({ items: z.array(z.object({ taskId: uuid, platform: z.enum(['instagram', 'youtube', 'facebook']) }).strict()).min(1).max(MAX), confirm: confirmed }).strict().parse(input);
  const a = await superAdmin(pool, token);
  return each(d.items, async (item) => {
    await deleteSocialPublication(pool, token, { id: item.taskId, platform: item.platform });
    await audit(pool, a, 'social_publication', item.taskId, item.platform, 'delete', { platform: item.platform, livePostUntouched: true });
  }, (item) => `${item.taskId}:${item.platform}`);
}

/** Super Admin: remove unwanted media in one go, through the ordinary file delete (a file a waiting post or the ad campaign uses is refused). */
export async function deleteSocialFiles(pool, token, input) {
  const d = z.object({ ids, confirm: confirmed }).strict().parse(input);
  const a = await superAdmin(pool, token);
  return each(d.ids, async (id) => {
    const [files] = await pool.execute('SELECT name FROM hostinger_social_files WHERE id = ?', [id]);
    await deleteSocialFile(pool, token, { id });
    await audit(pool, a, 'social_file', id, files[0]?.name ?? '', 'delete', {});
  }, (id) => id);
}
