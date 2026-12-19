/** Node-only Hostinger site visits: team requests, department head (or Super Admin) decides once,
 * the requester records one report per approved visit with private photos; the customer reads it in the portal. */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { resolveSession } from './auth.mjs';
import { withTransaction } from './transaction.mjs';
import { filterFor } from './projects.mjs';
import { mayManage } from './tasks.mjs';
import { queueLeadEmail } from './lead-email.mjs';

const uuid = z.string().uuid(), date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const EVENT = 'site_visit', MAX_TOTAL = 10 * 1024 * 1024;
const iso = (v) => (!v ? null : v instanceof Date ? v.toISOString() : new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(String(v)) ? String(v) : `${String(v).replace(' ', 'T')}Z`).toISOString());
const day = (v) => (!v ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const isCustomer = (a) => a.roles.length === 1 && a.roles[0] === 'customer';
const isSuper = (a) => a.roles.includes('super_admin');

async function actor(c, token) {
  const a = await resolveSession(c, token);
  if (!a) throw new Error('not-signed-in');
  if (!a.roles.length || a.roles.every((r) => r === 'vendor')) throw new Error('permission-denied');
  return a;
}
async function project(c, a, projectId, lock = false) {
  const f = isCustomer(a) ? { sql: 'p.customer_user_id = ?', params: [a.id] } : await filterFor(c, a);
  const [rows] = await c.execute(`SELECT p.id, p.name, p.department_id, p.owner_id, p.customer_name, p.customer_email, p.notify_customer, d.head_id FROM projects p JOIN leads l ON l.id = p.lead_id LEFT JOIN departments d ON d.id = p.department_id WHERE p.id = ? AND ${f.sql}${lock ? ' FOR UPDATE' : ''}`, [projectId, ...f.params]);
  if (!rows[0]) throw new Error('project-not-found');
  return rows[0];
}
const decides = (a, p) => isSuper(a) || (p.head_id && p.head_id === a.id);
async function notify(c, userId, title, body, link) {
  await c.execute('INSERT INTO notifications (id,user_id,title,body,link,is_read) VALUES (?,?,?,?,?,0)', [randomUUID(), userId, title.slice(0, 300), body, link]);
}
function photoBytes(p) {
  const raw = p.dataBase64.includes(',') ? p.dataBase64.slice(p.dataBase64.indexOf(',') + 1) : p.dataBase64;
  const b = Buffer.from(raw, 'base64');
  const ok = p.type === 'image/png' ? b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    : p.type === 'image/jpeg' || p.type === 'image/jpg' ? b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
    : p.type === 'image/webp' ? b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' : false;
  if (!b.length || !ok) throw new Error('visit-photo-invalid');
  return b;
}

export async function listVisitRequests(pool, token, input) {
  const { projectId } = z.object({ projectId: uuid }).strict().parse(input);
  const a = await actor(pool, token);
  if (isCustomer(a)) throw new Error('permission-denied');
  const p = await project(pool, a, projectId);
  const [rows] = await pool.execute('SELECT r.*, rq.full_name requester, dc.full_name decider FROM site_visit_requests r LEFT JOIN profiles rq ON rq.id = r.requested_by LEFT JOIN profiles dc ON dc.id = r.decided_by WHERE r.project_id = ? ORDER BY r.created_at DESC LIMIT 100', [p.id]);
  return {
    isHead: Boolean(decides(a, p)),
    items: rows.map((r) => ({ id: r.id, project_id: r.project_id, requested_by: r.requested_by, visit_date: day(r.visit_date), purpose: r.purpose, status: r.status, decision_note: r.decision_note, used_at: iso(r.used_at), created_at: iso(r.created_at), requester: r.requester ?? 'Team', decider: r.decided_by ? r.decider ?? 'Head' : null })),
  };
}

export async function requestSiteVisit(pool, token, input) {
  const d = z.object({ projectId: uuid, visitDate: date, purpose: z.string().trim().min(3).max(1000) }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await actor(c, token);
    if (isCustomer(a)) throw new Error('permission-denied');
    const p = await project(c, a, d.projectId, true);
    if (!await mayManage(c, a, p)) throw new Error('permission-denied');
    if (p.head_id === a.id) throw new Error('visit-head-decides');
    const id = randomUUID();
    await c.execute("INSERT INTO site_visit_requests (id,project_id,requested_by,visit_date,purpose,status,approver_id) VALUES (?,?,?,?,?,'pending',?)", [id, p.id, a.id, d.visitDate, d.purpose, p.head_id ?? null]);
    const link = `/projects/${p.id}`, body = `${p.name} — visit on ${d.visitDate}: ${d.purpose}`;
    if (p.head_id) await notify(c, p.head_id, 'Site visit approval needed', body, link);
    else { const [admins] = await c.execute("SELECT user_id FROM user_roles WHERE role = 'super_admin'"); for (const r of admins) await notify(c, r.user_id, 'Site visit approval needed', body, link); }
    return { ok: true, id };
  });
}

export async function decideSiteVisit(pool, token, input) {
  const d = z.object({ id: uuid, approve: z.boolean(), note: z.string().trim().max(500).nullable().optional() }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await actor(c, token);
    if (isCustomer(a)) throw new Error('permission-denied');
    const [rows] = await c.execute('SELECT * FROM site_visit_requests WHERE id = ? FOR UPDATE', [d.id]);
    const r = rows[0];
    if (!r) throw new Error('visit-not-found');
    const p = await project(c, a, r.project_id).catch(() => { throw new Error('visit-not-found'); });
    if (!decides(a, p) || r.requested_by === a.id) throw new Error('visit-head-only');
    if (r.status !== 'pending') throw new Error('visit-already-decided');
    await c.execute('UPDATE site_visit_requests SET status = ?, decided_by = ?, decided_at = UTC_TIMESTAMP(6), decision_note = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [d.approve ? 'approved' : 'rejected', a.id, d.note || null, r.id]);
    const [me] = await c.execute('SELECT full_name FROM profiles WHERE id = ?', [a.id]);
    await notify(c, r.requested_by, d.approve ? 'Site visit approved' : 'Site visit rejected', `${p.name} — ${day(r.visit_date)} · by ${me[0]?.full_name || 'Team head'}${d.note ? `: ${d.note}` : ''}`, `/projects/${p.id}`);
    return { ok: true };
  });
}

const photoSchema = z.object({ name: z.string().max(200), type: z.string().regex(/^image\/(png|jpe?g|webp)$/), dataBase64: z.string().min(8).max(14_000_000) }).strict();
export async function sendVisitReport(pool, token, input) {
  const d = z.object({ projectId: uuid, requestId: uuid, visitDate: date, notes: z.string().trim().min(3).max(3000), photos: z.array(photoSchema).max(6) }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await actor(c, token);
    if (isCustomer(a)) throw new Error('permission-denied');
    const p = await project(c, a, d.projectId);
    if (!await mayManage(c, a, p)) throw new Error('permission-denied');
    const [rows] = await c.execute('SELECT id, requested_by, status, used_at FROM site_visit_requests WHERE id = ? AND project_id = ? FOR UPDATE', [d.requestId, p.id]);
    const r = rows[0];
    if (!r || r.status !== 'approved' || r.used_at) throw new Error('visit-not-approved');
    const photos = d.photos.map((ph) => ({ ...ph, bytes: photoBytes(ph) }));
    if (photos.reduce((n, ph) => n + ph.bytes.length, 0) > MAX_TOTAL) throw new Error('visit-photo-invalid');
    await c.execute('UPDATE site_visit_requests SET used_at = UTC_TIMESTAMP(6), updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [r.id]);
    const updateId = randomUUID();
    const label = new Date(`${d.visitDate}T00:00:00Z`).toLocaleDateString('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });
    const emailing = Boolean(p.customer_email) && Boolean(Number(p.notify_customer ?? 1));
    await c.execute('INSERT INTO project_updates (id,project_id,event_type,title,body,actor_id,email_sent,is_internal) VALUES (?,?,?,?,?,?,?,0)', [updateId, p.id, EVENT, `Site visit report — ${label}`, d.notes, a.id, emailing ? 1 : 0]);
    for (const ph of photos) await c.execute('INSERT INTO hostinger_site_visit_photos (id,update_id,project_id,file_name,mime,bytes,uploaded_by) VALUES (?,?,?,?,?,?,?)', [randomUUID(), updateId, p.id, (ph.name || 'photo').replace(/[\r\n"]/g, '_').slice(0, 200), ph.type === 'image/jpg' ? 'image/jpeg' : ph.type, ph.bytes, a.id]);
    if (emailing) await queueLeadEmail(c, `site-visit:${updateId}`, p.customer_email, `Site visit report (${label}) — ${p.name}`, `Dear ${p.customer_name ?? 'Customer'},\n\nOur team visited the site for ${p.name} on ${label}.\n\n${d.notes}\n\n${photos.length ? `${photos.length} site photo(s) are available in your project portal.\n\n` : ''}Interior Home Expert`);
    return { ok: true, emailSent: emailing, photos: photos.length };
  });
}

export async function listVisitReports(pool, token, input) {
  const { projectId } = z.object({ projectId: uuid }).strict().parse(input);
  const a = await actor(pool, token);
  const p = await project(pool, a, projectId);
  const [rows] = await pool.execute('SELECT id, title, body, created_at FROM project_updates WHERE project_id = ? AND event_type = ? AND is_internal = 0 ORDER BY created_at DESC LIMIT 100', [p.id, EVENT]);
  const [photos] = await pool.execute('SELECT id, update_id FROM hostinger_site_visit_photos WHERE project_id = ? ORDER BY created_at', [p.id]);
  return rows.map((r) => ({ id: r.id, title: r.title, notes: r.body ?? '', created_at: iso(r.created_at), photoIds: photos.filter((x) => x.update_id === r.id).map((x) => x.id) }));
}

export async function visitPhoto(pool, token, input) {
  const { id } = z.object({ id: uuid }).strict().parse(input);
  const a = await actor(pool, token);
  const [rows] = await pool.execute('SELECT project_id, file_name, mime, bytes FROM hostinger_site_visit_photos WHERE id = ?', [id]);
  if (!rows[0]) throw new Error('visit-not-found');
  await project(pool, a, rows[0].project_id).catch(() => { throw new Error('visit-not-found'); });
  return { name: rows[0].file_name, mime: rows[0].mime, data: Buffer.from(rows[0].bytes).toString('base64') };
}

/** Pending visits for the approvals inbox: the project's head, or every pending one for Super Admin. */
export async function pendingVisitApprovals(c, a) {
  const [rows] = await c.execute(`SELECT r.id, r.project_id, r.visit_date, r.purpose, r.created_at, r.requested_by, p.name, rq.full_name requester FROM site_visit_requests r JOIN projects p ON p.id = r.project_id LEFT JOIN departments d ON d.id = p.department_id LEFT JOIN profiles rq ON rq.id = r.requested_by WHERE r.status = 'pending' AND r.requested_by <> ?${isSuper(a) ? '' : ' AND d.head_id = ?'} ORDER BY r.created_at DESC LIMIT 100`, isSuper(a) ? [a.id] : [a.id, a.id]);
  return rows.map((r) => ({ id: r.id, kind: 'site_visit', title: `Site visit — ${r.name}`, detail: `${day(r.visit_date)} · ${r.purpose ?? ''}`, requester: r.requester ?? 'Team', created_at: iso(r.created_at), link: `/projects/${r.project_id}` }));
}
