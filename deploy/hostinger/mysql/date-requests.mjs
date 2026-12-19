/** Node-only. Locked completion dates change only when the customer approves via an expiring private link. */
import { randomUUID, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { actorFor } from './projects.mjs';
import { mayManage, visibleProject } from './tasks.mjs';
import { withTransaction } from './transaction.mjs';
import { queueLeadEmail } from './lead-email.mjs';

const uuid = z.string().uuid(), capability = z.string().regex(/^[a-f0-9]{48}$/), date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const VALID_DAYS = 7;
const day = (v) => (v ? (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)) : null);
const iso = (v) => (v ? new Date(v).toISOString() : null);
const closed = (s) => ['closed', 'completed', 'cancelled'].includes(s);

/** Same people who may set dates: design team, or the assigned Site Engineer on execution. */
async function mayRequest(c, actor, p, row) {
  return row.parent_project_id ? row.owner_id === actor.id : mayManage(c, actor, p);
}
export async function listDateRequests(pool, token, input) {
  const { projectId } = z.object({ projectId: uuid }).strict().parse(input);
  const actor = await actorFor(pool, token);
  const p = await visibleProject(pool, actor, projectId);
  const [pr] = await pool.execute('SELECT parent_project_id,owner_id,end_date,status FROM projects WHERE id = ?', [projectId]);
  const [rows] = await pool.execute('SELECT r.id,r.old_date,r.new_date,r.reason,r.status,r.decided_at,r.created_at,l.token FROM project_date_requests r LEFT JOIN hostinger_date_request_links l ON l.request_id = r.id WHERE r.project_id = ? ORDER BY r.created_at DESC', [projectId]);
  const may = await mayRequest(pool, actor, p, pr[0]);
  return {
    canRequest: may && Boolean(pr[0].end_date) && !closed(pr[0].status) && !rows.some((r) => r.status === 'pending'),
    requests: rows.map((r) => ({ id: r.id, oldDate: day(r.old_date), newDate: day(r.new_date), reason: r.reason ?? null, status: r.status, decidedAt: iso(r.decided_at), createdAt: iso(r.created_at), reviewToken: may && r.status === 'pending' ? r.token ?? null : null })),
  };
}
export async function requestDateChange(pool, token, input, origin) {
  const d = z.object({ projectId: uuid, newDate: date, reason: z.string().trim().min(5).max(1000) }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const actor = await actorFor(c, token);
    const p = await visibleProject(c, actor, d.projectId, true);
    const [rows] = await c.execute('SELECT name,customer_email,customer_name,parent_project_id,owner_id,start_date,end_date,status FROM projects WHERE id = ? FOR UPDATE', [d.projectId]);
    const r = rows[0];
    if (!await mayRequest(c, actor, p, r)) throw new Error('permission-denied');
    if (closed(r.status)) throw new Error('project-not-active');
    if (!r.end_date) throw new Error('project-end-date-required');
    if (r.start_date && d.newDate < day(r.start_date)) throw new Error('end-before-start');
    if (d.newDate === day(r.end_date)) throw new Error('date-unchanged');
    if (!r.customer_email) throw new Error('customer-email-required');
    const [open] = await c.execute("SELECT id FROM project_date_requests WHERE project_id = ? AND status = 'pending' LIMIT 1 FOR UPDATE", [d.projectId]);
    if (open[0]) throw new Error('date-request-pending');
    const id = randomUUID(), t = randomBytes(24).toString('hex');
    await c.execute("INSERT INTO project_date_requests (id,project_id,requested_by,old_date,new_date,reason,status) VALUES (?,?,?,?,?,?,'pending')", [id, d.projectId, actor.id, day(r.end_date), d.newDate, d.reason]);
    await c.execute(`INSERT INTO hostinger_date_request_links (request_id,token,expires_at) VALUES (?,?,TIMESTAMPADD(DAY,${VALID_DAYS},UTC_TIMESTAMP(6)))`, [id, t]);
    await c.execute("INSERT INTO project_updates (id,project_id,event_type,title,body,actor_id,email_sent,is_internal) VALUES (?,?,'end_date_request',?,?,?,0,1)", [randomUUID(), d.projectId, `Completion date change requested → ${d.newDate}`, d.reason, actor.id]);
    const url = `${origin}/date-change/${t}`;
    await queueLeadEmail(c, `date-request:${id}:sent`, r.customer_email, `Completion date change request — ${r.name}`, `Dear ${r.customer_name ?? 'Customer'},\n\nOur team has requested to change the planned completion date of ${r.name} from ${day(r.end_date)} to ${d.newDate}.\n\nReason: ${d.reason}\n\nPlease approve or decline here: ${url}\n\nThis link is valid for ${VALID_DAYS} days.\n\nInterior Home Expert`);
    return { id, url };
  });
}
async function byToken(c, t, lock = false) {
  const [rows] = await c.execute(`SELECT r.id,r.project_id,r.requested_by,r.old_date,r.new_date,r.reason,r.status,r.decided_at,l.expires_at <= UTC_TIMESTAMP(6) expired,p.name,p.customer_name,p.status project_status FROM hostinger_date_request_links l JOIN project_date_requests r ON r.id = l.request_id JOIN projects p ON p.id = r.project_id WHERE l.token = ?${lock ? ' FOR UPDATE' : ''}`, [t]);
  if (!rows[0]) throw new Error('date-request-not-found');
  return rows[0];
}
/** Allowlisted customer view: no internal identities or amounts. */
export async function readPublicDateRequest(pool, input) {
  const { token } = z.object({ token: capability }).strict().parse(input);
  const r = await byToken(pool, token);
  return { projectName: r.name, customerName: r.customer_name ?? null, oldDate: day(r.old_date), newDate: day(r.new_date), reason: r.reason ?? null, status: r.status === 'pending' && r.expired ? 'expired' : r.status, decidedAt: iso(r.decided_at) };
}
export async function decidePublicDateRequest(pool, input) {
  const d = z.object({ token: capability, approve: z.boolean() }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const r = await byToken(c, d.token, true);
    const [locked] = await c.execute('SELECT status FROM project_date_requests WHERE id = ? FOR UPDATE', [r.id]);
    const status = d.approve ? 'approved' : 'rejected';
    if (locked[0].status !== 'pending') { if (locked[0].status === status) return { status }; throw new Error('date-request-decided'); }
    if (r.expired) throw new Error('date-request-expired');
    const [p] = await c.execute('SELECT end_date,status FROM projects WHERE id = ? FOR UPDATE', [r.project_id]);
    if (closed(p[0].status)) throw new Error('project-not-active');
    // The locked date must still be the one the customer was shown.
    if (d.approve && day(p[0].end_date) !== day(r.old_date)) throw new Error('date-request-stale');
    await c.execute('UPDATE project_date_requests SET status = ?,decided_at = UTC_TIMESTAMP(6),updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [status, r.id]);
    if (d.approve) await c.execute('UPDATE projects SET end_date = ?,updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [day(r.new_date), r.project_id]);
    await c.execute("INSERT INTO project_updates (id,project_id,event_type,title,body,actor_id,email_sent,is_internal) VALUES (?,?,'end_date_set',?,?,NULL,0,?)", [randomUUID(), r.project_id, d.approve ? 'Completion date updated' : 'Completion date change declined by customer', d.approve ? `Planned completion is now ${day(r.new_date)}.` : `Requested date ${day(r.new_date)} was not approved.`, d.approve ? 0 : 1]);
    await c.execute('INSERT INTO notifications (id,user_id,title,body,link,is_read) VALUES (?,?,?,?,?,0)', [randomUUID(), r.requested_by, d.approve ? 'Customer approved new completion date' : 'Customer declined date change', `${r.name}: ${day(r.new_date)}`, `/projects/${r.project_id}`]);
    return { status };
  });
}
