/** Node-only: raising the daily budget of a launched ad campaign. The assigned employee or a reviewer asks; a reviewer
 * of the task who did not ask approves, and only then is the new budget sent to Meta or Google. A platform refusal is an
 * answer ({ ok: false, reason, detail }), the request stays open and the saved budget is unchanged. */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withTransaction } from './transaction.mjs';
import { socialEvent, socialIso, socialNotify, socialPermissions, socialScope, socialTask } from './social.mjs';
import { adCampaignOf } from './ads-task.mjs';
import { adsAccount, noteAdsSync } from './ads-connect.mjs';
import { AdsError, googleSetBudget, metaSetBudget } from './ads-platforms.mjs';
import { taskApproved } from './ads-rules.mjs';

const uuid = z.string().uuid();
const refuse = (code) => { throw new Error(code); };
const parse = (text) => { try { const d = JSON.parse(text); return d && typeof d === 'object' ? d : null; } catch { return null; } };
const LIVE = ['active', 'paused'];
/** Who may ask for a higher budget: the campaign's employee or anyone who reviews its task, once it is launched. */
export const canRequestBudget = ({ employee, manager, taskStatus, campaignStatus }) => (Boolean(employee) || Boolean(manager)) && taskApproved(taskStatus) && LIVE.includes(campaignStatus);
/** Who may approve it: a reviewer of the task, never the person who asked. */
export const canDecideBudget = ({ manager, requestedBy, actorId }) => Boolean(manager) && requestedBy !== actorId;

/** The open request of each campaign, for the campaign window and the list. Empty before the table is imported. */
export async function budgetRequests(c, campaignIds) {
  if (!campaignIds.length) return [];
  try {
    const [rows] = await c.execute(`SELECT r.id,r.campaign_id,r.from_budget,r.to_budget,r.reason,r.status,r.requested_by,r.failure,r.created_at,p.full_name requester FROM hostinger_ads_budget_requests r LEFT JOIN profiles p ON p.id=r.requested_by WHERE r.status='pending' AND r.campaign_id IN (${campaignIds.map(() => '?').join(',')})`, campaignIds);
    return rows.map((r) => ({ id: r.id, campaignId: r.campaign_id, from: Number(r.from_budget), to: Number(r.to_budget), reason: r.reason, requestedBy: r.requested_by, requester: r.requester ?? null, failure: r.failure ?? null, createdAt: socialIso(r.created_at) }));
  } catch (error) { if (error?.code === 'ER_NO_SUCH_TABLE') return []; throw error; }
}

export async function requestAdBudget(pool, token, input) {
  const d = z.object({ taskId: uuid, dailyBudget: z.number().finite().positive().max(10000000), reason: z.string().trim().max(500).default('') }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await socialScope(c, token);
    const t = await socialTask(c, a, d.taskId, true);
    const row = await adCampaignOf(c, t.id, true);
    const perms = socialPermissions(a, t);
    if (!row || !canRequestBudget({ employee: perms.employee, manager: perms.manager, taskStatus: t.status, campaignStatus: row.status })) refuse('ads-budget-refused');
    const current = Number(parse(row.details)?.dailyBudget ?? 0);
    if (!(d.dailyBudget > current)) refuse('ads-budget-not-increase');
    try {
      const [open] = await c.execute("SELECT id FROM hostinger_ads_budget_requests WHERE campaign_id = ? AND status = 'pending' FOR UPDATE", [row.id]);
      if (open.length) refuse('ads-budget-pending');
      const id = randomUUID();
      await c.execute('INSERT INTO hostinger_ads_budget_requests (id,campaign_id,from_budget,to_budget,reason,requested_by) VALUES (?,?,?,?,?,?)', [id, row.id, current, d.dailyBudget, d.reason, a.id]);
      await socialEvent(c, a, t.id, 'ad_budget_requested', `${current} → ${d.dailyBudget}${d.reason ? ` · ${d.reason}` : ''}`);
      const approver = t.manager_id !== a.id ? t.manager_id : null;
      if (approver) await socialNotify(c, approver, 'Ad budget increase awaiting approval', row.name);
      return { id };
    } catch (error) { if (error?.code === 'ER_NO_SUCH_TABLE') throw new Error('hr-tables-missing', { cause: error }); throw error; }
  });
}

export async function decideAdBudget(pool, token, input, { fetch: f }) {
  const d = z.object({ id: uuid, approve: z.boolean() }).strict().parse(input);
  const conn = await pool.getConnection();
  const lock = 'crm-ad-budget-' + d.id.toLowerCase();
  try {
    const [rows] = await conn.execute('SELECT GET_LOCK(?,0) acquired', [lock]);
    if (Number(rows[0]?.acquired) !== 1) refuse('ads-budget-refused');
    try {
      return await applyDecision(conn, token, d, f);
    } finally {
      await conn.execute('SELECT RELEASE_LOCK(?)', [lock]);
    }
  } catch (error) {
    if (error?.fatal || error?.code) conn.destroy();
    throw error;
  } finally { conn.release(); }
}

// Use the reserved connection for both transactions so concurrent decisions cannot exhaust the pool.
async function applyDecision(pool, token, d, f) {
  const transaction = async (fn) => {
    await pool.beginTransaction();
    try { const result = await fn(pool); await pool.commit(); return result; }
    catch (error) { await pool.rollback(); throw error; }
  };
  const begun = await transaction(async (c) => {
    const a = await socialScope(c, token);
    const [rows] = await c.execute('SELECT * FROM hostinger_ads_budget_requests WHERE id = ? FOR UPDATE', [d.id]);
    const r = rows[0];
    if (!r) refuse('record-not-found');
    const [campaigns] = await c.execute('SELECT * FROM hostinger_ads_campaigns WHERE id = ? FOR UPDATE', [r.campaign_id]);
    const row = campaigns[0];
    if (!row) refuse('record-not-found');
    const t = await socialTask(c, a, row.task_id, true);
    if (r.status !== 'pending' || !canDecideBudget({ manager: socialPermissions(a, t).manager, requestedBy: r.requested_by, actorId: a.id })) refuse('ads-budget-refused');
    if (!d.approve) {
      await c.execute("UPDATE hostinger_ads_budget_requests SET status='rejected',decided_by=?,decided_at=UTC_TIMESTAMP(6) WHERE id = ?", [a.id, r.id]);
      await socialEvent(c, a, t.id, 'ad_budget_rejected', row.name);
      await socialNotify(c, r.requested_by, 'Ad budget increase rejected', row.name);
      return null;
    }
    if (!LIVE.includes(row.status) || Number(parse(row.details)?.dailyBudget) !== Number(r.from_budget)) refuse('ads-budget-refused');
    return { a, t, r, row };
  });
  if (!begun) return { ok: true, status: 'rejected' };
  const { a, t, r, row } = begun, amount = Number(r.to_budget), external = parse(row.external ?? '');
  try {
    const account = external?.accountId ? await adsAccount(pool, row.provider, f, external.accountId) : null;
    if (!account) refuse('ads-account-missing');
    if (row.provider === 'meta') await metaSetBudget(f, account.token, external.adSetId, amount, account.currency,external.secondMinor);
    else await googleSetBudget(f, account.auth, account.accountId, external.campaign, amount);
  } catch (error) {
    if (!(error instanceof AdsError)) throw error;
    await pool.execute('UPDATE hostinger_ads_budget_requests SET failure = ? WHERE id = ?', [error.detail || error.category, r.id]);
    await noteAdsSync(pool, row.provider, error.category, external?.accountId ?? null);
    return { ok: false, reason: error.category, detail: error.detail };
  }
  await transaction(async (c) => {
    const [fresh] = await c.execute('SELECT details FROM hostinger_ads_campaigns WHERE id = ? FOR UPDATE', [row.id]);
    await c.execute('UPDATE hostinger_ads_campaigns SET details = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [JSON.stringify({ ...parse(fresh[0].details), dailyBudget: amount }), row.id]);
    await c.execute("UPDATE hostinger_ads_budget_requests SET status='approved',failure=NULL,decided_by=?,decided_at=UTC_TIMESTAMP(6) WHERE id = ?", [a.id, r.id]);
    await socialEvent(c, a, t.id, 'ad_budget_raised', `${Number(r.from_budget)} → ${amount}`);
    await c.execute('INSERT INTO audit_logs (id, actor_id, entity_type, entity_id, entity_label, action, field_name, old_value, new_value) VALUES (?,?,?,?,?,?,?,?,?)', [randomUUID(), a.id, 'ad_campaign', row.id, row.name, 'update', 'daily_budget', String(Number(r.from_budget)), String(amount)]);
    await socialNotify(c, r.requested_by, 'Ad budget increase approved', row.name);
  });
  return { ok: true, status: 'approved', dailyBudget: amount };
}
