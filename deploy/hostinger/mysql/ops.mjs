/** Node-only customer issues, approvals inbox, SLA board, reconciliation, manager reassignment and company settings.
 * Every scope is decided from the server session; files stay private in MySQL. */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { resolveSession } from './auth.mjs';
import { withTransaction } from './transaction.mjs';
import { filterFor } from './projects.mjs';
import { staff, teamScope } from './hr.mjs';
import { staleLevel } from '../../../src/lib/crm/staleness.ts';
import { computeReconciliation } from '../../../src/lib/crm/reconciliation-core.ts';
import { DEFAULT_RATE_PER_SQFT } from '../../../src/lib/crm/types.ts';
import { pendingVisitApprovals } from './site-visits.mjs';
import { assertSalesReporting, syncSalesReporting } from './sales-hierarchy.mjs';

const uuid = z.string().uuid();
const iso = (v) => (!v ? null : v instanceof Date ? v.toISOString() : new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(String(v)) ? String(v) : `${String(v).replace(' ', 'T')}Z`).toISOString());
const day = (v) => (!v ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const has = (a, ...r) => a.roles.some((x) => r.includes(x));
const marks = (n) => Array.from({ length: n }, () => '?').join(',');
const isCustomer = (a) => a.roles.includes('customer') && a.roles.length === 1;

// ---------- Customer issues (escalations) ----------
const FILE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']);
const fileSchema = z.object({ base64: z.string().min(20).max(11_000_000), contentType: z.string().max(80), fileName: z.string().max(160).optional() }).strict();
function decodeFile(f) {
  const raw = f.base64.includes(',') ? f.base64.slice(f.base64.indexOf(',') + 1) : f.base64;
  const bytes = Buffer.from(raw, 'base64');
  const sig = bytes.subarray(0, 4).toString('hex');
  const ok = f.contentType === 'application/pdf' ? sig === '25504446' : f.contentType === 'image/png' ? sig === '89504e47' : f.contentType === 'image/jpeg' ? sig.startsWith('ffd8ff') : f.contentType === 'image/webp' ? bytes.subarray(8, 12).toString() === 'WEBP' : false;
  if (!FILE_MIME.has(f.contentType) || !bytes.length || bytes.length > 8_000_000 || !ok) throw new Error('issue-file-invalid');
  return bytes;
}
async function issueActor(c, token) {
  const a = await resolveSession(c, token);
  if (!a) throw new Error('not-signed-in');
  if (!a.roles.length || a.roles.every((r) => r === 'vendor')) throw new Error('permission-denied');
  return a;
}
/** Customers see issues on their own projects; staff see issues on projects they can see. */
async function visibleProject(c, a, projectId) {
  const f = isCustomer(a) ? { sql: 'p.customer_user_id = ?', params: [a.id] } : await filterFor(c, a);
  const [rows] = await c.execute(`SELECT p.id, p.name, p.customer_user_id, p.owner_id, p.department_id, p.lead_id FROM projects p JOIN leads l ON l.id = p.lead_id WHERE p.id = ? AND ${f.sql}`, [projectId, ...f.params]);
  if (!rows[0]) throw new Error('project-not-found');
  return rows[0];
}
async function visibleEscalation(c, a, id, lock = false) {
  const [rows] = await c.execute(`SELECT id, project_id, title, status, raised_by FROM escalations WHERE id = ?${lock ? ' FOR UPDATE' : ''}`, [id]);
  if (!rows[0]) throw new Error('issue-not-found');
  await visibleProject(c, a, rows[0].project_id).catch(() => { throw new Error('issue-not-found'); });
  return rows[0];
}
async function actorName(c, id) {
  const [r] = await c.execute('SELECT full_name, email FROM profiles WHERE id = ?', [id]);
  return r[0]?.full_name || r[0]?.email || null;
}
async function logEvent(c, e) {
  await c.execute('INSERT INTO escalation_events (id,escalation_id,project_id,action,note,actor_id,actor_name,actor_side) VALUES (?,?,?,?,?,?,?,?)', [randomUUID(), e.escalationId, e.projectId, e.action, e.note ?? null, e.actorId, await actorName(c, e.actorId), e.side]);
}
async function projectUpdate(c, projectId, eventType, title, body, actorId) {
  await c.execute('INSERT INTO project_updates (id,project_id,event_type,title,body,actor_id,email_sent,is_internal) VALUES (?,?,?,?,?,?,0,0)', [randomUUID(), projectId, eventType, title.slice(0, 500), body, actorId]);
}
async function storeFiles(c, escalationId, projectId, a, files, side) {
  for (const f of files) {
    const bytes = decodeFile(f), id = randomUUID(), name = (f.fileName || 'attachment').replace(/[\r\n"]/g, '_').slice(0, 160);
    await c.execute('INSERT INTO escalation_attachments (id,escalation_id,file_name,storage_path,content_type,size_bytes,uploaded_by) VALUES (?,?,?,?,?,?,?)', [id, escalationId, name, `hostinger/${id}`, f.contentType, bytes.length, a.id]);
    await c.execute('INSERT INTO hostinger_escalation_files (attachment_id,mime,bytes) VALUES (?,?,?)', [id, f.contentType, bytes]);
    await logEvent(c, { escalationId, projectId, action: 'attachment_added', note: name, actorId: a.id, side });
  }
}
export async function listEscalations(pool, token, input) {
  const { projectId } = z.object({ projectId: uuid.optional() }).strict().parse(input ?? {});
  const a = await issueActor(pool, token);
  const f = isCustomer(a) ? { sql: 'p.customer_user_id = ?', params: [a.id] } : await filterFor(pool, a);
  const [rows] = await pool.execute(`SELECT e.* FROM escalations e JOIN projects p ON p.id = e.project_id JOIN leads l ON l.id = p.lead_id WHERE ${f.sql}${projectId ? ' AND e.project_id = ?' : ''} ORDER BY e.created_at DESC LIMIT 200`, [...f.params, ...(projectId ? [projectId] : [])]);
  const ids = rows.map((r) => r.id);
  const [files] = ids.length ? await pool.execute(`SELECT id,escalation_id,file_name,content_type,size_bytes,created_at FROM escalation_attachments WHERE escalation_id IN (${marks(ids.length)})`, ids) : [[]];
  return rows.map((r) => ({
    id: r.id, project_id: r.project_id, raised_by: r.raised_by, title: r.title, details: r.details, status: r.status,
    resolution_note: r.resolution_note, resolved_by: r.resolved_by, resolved_at: iso(r.resolved_at), closed_at: iso(r.closed_at),
    customer_feedback: r.customer_feedback, created_at: iso(r.created_at), updated_at: iso(r.updated_at),
    attachments: files.filter((x) => x.escalation_id === r.id).map((x) => ({ id: x.id, file_name: x.file_name, content_type: x.content_type, size_bytes: Number(x.size_bytes ?? 0), created_at: iso(x.created_at), url: null, fileId: x.id })),
  }));
}
export async function listEscalationEvents(pool, token, input) {
  const d = z.object({ projectId: uuid.optional(), escalationId: uuid.optional() }).strict().parse(input ?? {});
  const a = await issueActor(pool, token);
  const f = isCustomer(a) ? { sql: 'p.customer_user_id = ?', params: [a.id] } : await filterFor(pool, a);
  const extra = [], params = [];
  if (d.projectId) { extra.push('ev.project_id = ?'); params.push(d.projectId); }
  if (d.escalationId) { extra.push('ev.escalation_id = ?'); params.push(d.escalationId); }
  const [rows] = await pool.execute(`SELECT ev.* FROM escalation_events ev JOIN projects p ON p.id = ev.project_id JOIN leads l ON l.id = p.lead_id WHERE ${f.sql}${extra.map((x) => ` AND ${x}`).join('')} ORDER BY ev.created_at DESC LIMIT 500`, [...f.params, ...params]);
  return rows.map((r) => ({ id: r.id, escalation_id: r.escalation_id, project_id: r.project_id, action: r.action, note: r.note, actor_id: r.actor_id, actor_name: r.actor_name, actor_side: r.actor_side, created_at: iso(r.created_at) }));
}
export async function raiseEscalation(pool, token, input) {
  const d = z.object({ projectId: uuid, title: z.string().trim().min(4).max(140), details: z.string().trim().max(2000).nullable().optional(), files: z.array(fileSchema).max(5).optional() }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await issueActor(c, token);
    if (!isCustomer(a)) throw new Error('issue-customer-only');
    const p = await visibleProject(c, a, d.projectId);
    const id = randomUUID();
    await c.execute("INSERT INTO escalations (id,project_id,raised_by,title,details,status) VALUES (?,?,?,?,?,'open')", [id, p.id, a.id, d.title, d.details || null]);
    await storeFiles(c, id, p.id, a, d.files ?? [], 'customer');
    await logEvent(c, { escalationId: id, projectId: p.id, action: 'raised', note: d.title, actorId: a.id, side: 'customer' });
    await projectUpdate(c, p.id, 'escalation_raised', `Issue raised: ${d.title}`, d.details || null, a.id);
    const [people] = await c.execute("SELECT DISTINCT x.id FROM (SELECT ? id UNION SELECT head_id FROM departments WHERE id = ? UNION SELECT user_id FROM project_members WHERE project_id = ? UNION SELECT assigned_to FROM leads WHERE id = ? UNION SELECT user_id FROM user_roles WHERE role = 'super_admin') x WHERE x.id IS NOT NULL AND x.id <> ?", [p.owner_id, p.department_id, p.id, p.lead_id, a.id]);
    for (const r of people) await c.execute('INSERT INTO notifications (id,user_id,title,body,link,is_read) VALUES (?,?,?,?,?,0)', [randomUUID(), r.id, `Customer issue: ${d.title}`.slice(0, 300), `${p.name}${d.details ? ` — ${d.details}` : ''}`, '/escalations']);
    return { ok: true, id };
  });
}
export async function addEscalationFiles(pool, token, input) {
  const d = z.object({ escalationId: uuid, files: z.array(fileSchema).min(1).max(5) }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await issueActor(c, token);
    const e = await visibleEscalation(c, a, d.escalationId, true);
    if (e.status === 'closed') throw new Error('issue-closed');
    await storeFiles(c, e.id, e.project_id, a, d.files, e.raised_by === a.id ? 'customer' : 'team');
    return { ok: true, count: d.files.length };
  });
}
export async function resolveEscalation(pool, token, input) {
  const d = z.object({ escalationId: uuid, note: z.string().trim().max(1000).nullable().optional() }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await issueActor(c, token);
    if (isCustomer(a)) throw new Error('permission-denied');
    const e = await visibleEscalation(c, a, d.escalationId, true);
    if (e.raised_by === a.id) throw new Error('permission-denied');
    if (e.status === 'closed') throw new Error('issue-closed');
    await c.execute("UPDATE escalations SET status = 'resolved', resolved_by = ?, resolution_note = ?, resolved_at = UTC_TIMESTAMP(6), updated_at = UTC_TIMESTAMP(6) WHERE id = ?", [a.id, d.note || null, e.id]);
    await logEvent(c, { escalationId: e.id, projectId: e.project_id, action: 'resolved', note: d.note || null, actorId: a.id, side: 'team' });
    await projectUpdate(c, e.project_id, 'escalation_resolved', `Issue marked resolved: ${e.title}`, `${await actorName(c, a.id) || 'Our team'} says this is fixed${d.note ? ` — ${d.note}` : ''}. Please confirm it in your portal so we can close it.`, a.id);
    return { ok: true };
  });
}
export async function confirmEscalation(pool, token, input) {
  const d = z.object({ escalationId: uuid, ok: z.boolean(), feedback: z.string().trim().max(1000).nullable().optional() }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await issueActor(c, token);
    const e = await visibleEscalation(c, a, d.escalationId, true);
    if (e.raised_by !== a.id) throw new Error('issue-raiser-only');
    if (e.status !== 'resolved') throw new Error('issue-not-resolved');
    if (d.ok) await c.execute("UPDATE escalations SET status = 'closed', closed_at = UTC_TIMESTAMP(6), customer_feedback = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?", [d.feedback || null, e.id]);
    else await c.execute("UPDATE escalations SET status = 'open', resolved_at = NULL, resolved_by = NULL, customer_feedback = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?", [d.feedback || null, e.id]);
    await logEvent(c, { escalationId: e.id, projectId: e.project_id, action: d.ok ? 'closed_by_customer' : 'reopened_by_customer', note: d.feedback || null, actorId: a.id, side: 'customer' });
    await projectUpdate(c, e.project_id, d.ok ? 'escalation_closed' : 'escalation_reopened', d.ok ? `Customer confirmed OK: ${e.title}` : `Customer reopened: ${e.title}`, d.feedback || null, a.id);
    return { ok: true, status: d.ok ? 'closed' : 'open' };
  });
}
export async function escalationFile(pool, token, input) {
  const { id } = z.object({ id: uuid }).strict().parse(input);
  const a = await issueActor(pool, token);
  const [rows] = await pool.execute('SELECT a.escalation_id, a.file_name, f.mime, f.bytes FROM escalation_attachments a JOIN hostinger_escalation_files f ON f.attachment_id = a.id WHERE a.id = ?', [id]);
  if (!rows[0]) throw new Error('issue-not-found');
  await visibleEscalation(pool, a, rows[0].escalation_id);
  return { name: rows[0].file_name, mime: rows[0].mime, data: Buffer.from(rows[0].bytes).toString('base64') };
}

// ---------- Approvals inbox ----------
export async function listMyApprovals(pool, token) {
  const a = await staff(pool, token);
  // Every Sales Head may decide any pending quotation review, so the inbox shows them all.
  const sa = has(a, 'super_admin', 'sales_head');
  const [rows] = await pool.execute(`SELECT r.quotation_id, r.gst_required, r.discount_required, r.requested_by, r.updated_at created_at, q.quote_number, q.customer_name, q.total_amount, pr.full_name requester FROM hostinger_quotation_reviews r JOIN quotations q ON q.id = r.quotation_id LEFT JOIN profiles pr ON pr.id = r.requested_by WHERE r.status = 'pending' AND r.requested_by <> ?${sa ? '' : ' AND r.reviewer_id = ?'} ORDER BY r.updated_at DESC LIMIT 200`, sa ? [a.id] : [a.id, a.id]);
  const quotes = rows.map((r) => ({
    id: r.quotation_id, kind: r.gst_required && !r.discount_required ? 'gst' : 'discount',
    title: `Quotation review — ${r.quote_number} · ${r.customer_name ?? 'Customer'}`,
    detail: `₹${new Intl.NumberFormat('en-IN').format(Number(r.total_amount) || 0)}${r.gst_required ? ' · GST off requested' : ''}${r.discount_required ? ' · discount above limit' : ''}`,
    requester: r.requester ?? 'Team', created_at: iso(r.created_at), link: '/quotations',
  }));
  return [...quotes, ...await pendingVisitApprovals(pool, a)].toSorted((x, y) => String(y.created_at).localeCompare(String(x.created_at)));
}

// ---------- SLA board ----------
export async function getSlaBoard(pool, token) {
  const a = await staff(pool, token);
  const isAdmin = has(a, 'super_admin'), isSalesHead = has(a, 'sales_head'), isFinanceHead = has(a, 'finance_head', 'finance_manager'), isTeamHead = has(a, 'team_head');
  if (!isAdmin && !isSalesHead && !isFinanceHead && !isTeamHead) throw new Error('sla-heads-only');
  const [profiles] = await pool.execute('SELECT id, full_name, email, department_id FROM profiles');
  const [depts] = await pool.execute('SELECT id, name FROM departments');
  const prof = new Map(profiles.map((p) => [p.id, p])), deptName = new Map(depts.map((d) => [d.id, d.name]));
  const me = prof.get(a.id), now = Date.now(), H = 3_600_000, today = new Date().toISOString().slice(0, 10);
  const since = (v, sla) => (v ? Math.floor((now - new Date(iso(v)).getTime()) / H) - sla : -1);
  const items = [];
  const push = (i) => {
    if (i.lateHours <= 0) return;
    const p = i.ownerId ? prof.get(i.ownerId) : null;
    items.push({ ...i, ownerName: p?.full_name || p?.email || 'Unassigned', teamName: (p?.department_id && deptName.get(p.department_id)) || 'No team' });
  };
  const [leads] = await pool.execute("SELECT l.id, l.name, l.status, l.assigned_to, l.next_follow_up, l.created_at, l.lead_code, (SELECT MAX(x.completed_at) FROM lead_activities x WHERE x.lead_id = l.id) last_activity FROM leads l WHERE l.next_follow_up IS NULL AND l.status NOT IN ('lost','qualified','cancelled') LIMIT 1000");
  for (const l of leads) {
    const s = staleLevel({ lead: { ...l, created_at: iso(l.created_at) }, lastActivityAt: iso(l.last_activity), closed: false });
    if (s.level === 'late') push({ id: l.id, kind: 'lead', group: 'sales', to: '/leads', title: `${l.lead_code ? `${l.lead_code} · ` : ''}${l.name} — no update`, lateHours: (s.days - 1) * 24, ownerId: l.assigned_to });
  }
  const [quotes] = await pool.execute("SELECT id, quote_number, customer_name, created_by, sent_at FROM quotations WHERE status = 'sent' AND viewed_at IS NULL LIMIT 500");
  for (const q of quotes) push({ id: q.id, kind: 'quotation', group: 'sales', to: '/quotations', title: `${q.quote_number} · ${q.customer_name} — not viewed`, lateHours: since(q.sent_at, 48), ownerId: q.created_by });
  const [reviews] = await pool.execute("SELECT r.quotation_id, r.reviewer_id, r.updated_at created_at, q.quote_number FROM hostinger_quotation_reviews r JOIN quotations q ON q.id = r.quotation_id WHERE r.status = 'pending' LIMIT 500");
  for (const r of reviews) push({ id: r.quotation_id, kind: 'approval', group: 'sales', to: '/quotations', title: `${r.quote_number} review awaiting decision`, lateHours: since(r.created_at, 24), ownerId: r.reviewer_id });
  const [refunds] = await pool.execute("SELECT id, amount, created_at FROM refund_requests WHERE status = 'pending' LIMIT 500");
  for (const r of refunds) push({ id: r.id, kind: 'refund', group: 'finance', to: '/payments', title: `Refund ₹${Number(r.amount).toLocaleString('en-IN')} awaiting approval`, lateHours: since(r.created_at, 24), ownerId: null });
  const [pays] = await pool.execute("SELECT s.stage, s.amount, s.due_date, s.project_id, p.name, p.owner_id FROM project_payments s JOIN projects p ON p.id = s.project_id WHERE s.due_date < ? AND s.status <> 'paid' LIMIT 500", [today]);
  for (const p of pays) push({ id: p.project_id, kind: 'payment', group: 'finance', to: '/payments', title: `${p.name ?? 'Project'} · ${p.stage} ₹${Number(p.amount).toLocaleString('en-IN')} overdue`, lateHours: since(`${day(p.due_date)}T23:59:59Z`, 0), ownerId: p.owner_id });
  const [projects] = await pool.execute("SELECT id, name, owner_id, end_date, status FROM projects WHERE end_date < ? AND status NOT IN ('completed','cancelled','closed') LIMIT 500", [today]);
  for (const p of projects) push({ id: p.id, kind: 'project', group: 'delivery', to: '/projects', title: `${p.name} — past end date`, lateHours: since(`${day(p.end_date)}T23:59:59Z`, 0), ownerId: p.owner_id });
  const visible = items.filter((i) => isAdmin || (isSalesHead && i.group === 'sales') || (isFinanceHead && (i.group === 'finance' || i.kind === 'approval')) || (isTeamHead && me?.department_id && i.ownerId && prof.get(i.ownerId)?.department_id === me.department_id));
  visible.sort((x, y) => y.lateHours - x.lateHours);
  return { items: visible };
}

// ---------- Reconciliation ----------
export async function getReconciliation(pool, token) {
  const a = await staff(pool, token);
  if (!has(a, 'super_admin', 'finance_head', 'finance_manager', 'finance_executive')) throw new Error('finance-only');
  const [projects] = await pool.execute('SELECT id, name, customer_name, total_amount, advance_paid FROM projects ORDER BY created_at DESC LIMIT 500');
  const [stages] = await pool.execute('SELECT project_id, amount, status FROM project_payments');
  const [requests] = await pool.execute('SELECT project_id, amount, status, purpose FROM payment_requests');
  const [events] = await pool.execute('SELECT project_id, action, amount FROM payment_events');
  return computeReconciliation(projects, stages, requests, events);
}

// ---------- My Team: manager reassignment ----------
export async function reassignTeamManager(pool, token, input) {
  const d = z.object({ userId: uuid, managerId: uuid.nullable() }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (has(a, 'hr_executive') && !has(a, 'super_admin', 'hr_head')) throw new Error('permission-denied');
    if (d.userId === a.id) throw new Error('reassign-out-of-scope');
    const scope = await teamScope(c, a);
    const inScope = (id) => scope === null || scope.has(id);
    const [t] = await c.execute("SELECT id, EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id = profiles.id AND r.role = 'super_admin') sa FROM profiles WHERE id = ? FOR UPDATE", [d.userId]);
    if (!t[0] || t[0].sa || !inScope(d.userId)) throw new Error('reassign-out-of-scope');
    if (d.managerId) {
      if (d.managerId === d.userId || !inScope(d.managerId)) throw new Error('reassign-out-of-scope');
      const [people] = await c.execute('SELECT id, manager_id FROM profiles');
      let frontier = [d.userId]; const below = new Set();
      while (frontier.length) { const next = []; for (const p of people) if (frontier.includes(p.manager_id) && !below.has(p.id)) { below.add(p.id); next.push(p.id); } frontier = next; }
      if (below.has(d.managerId)) throw new Error('reassign-out-of-scope');
    }
    if (d.managerId) await assertSalesReporting(c, d.userId, d.managerId);
    await c.execute('UPDATE profiles SET manager_id = ?, manager_locked = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [d.managerId, d.managerId ? 1 : 0, d.userId]);
    const [target] = await c.execute('SELECT department_id FROM profiles WHERE id=?', [d.userId]);
    await syncSalesReporting(c, target[0]?.department_id);
    await c.execute("INSERT INTO audit_logs (id,actor_id,entity_type,entity_id,action,field_name,new_value) VALUES (?,?,'profile',?,'update','manager_id',?)", [randomUUID(), a.id, d.userId, d.managerId]);
    return { ok: true };
  });
}

// ---------- Company settings ----------
const KEYS = ['payment_qr', 'company_billing', 'quotation_terms', 'quotation_pricing', 'service_terms', 'service_deliverables'];
async function readSettings(c) {
  const [rows] = await c.execute(`SELECT \`key\`, value FROM app_settings WHERE \`key\` IN (${marks(KEYS.length)})`, KEYS);
  return Object.fromEntries(rows.map((r) => [r.key, typeof r.value === 'string' ? JSON.parse(r.value) : r.value ?? {}]));
}
const strings = (v) => (Array.isArray(v) ? v.filter((t) => typeof t === 'string' && t.trim()) : []);
export async function getQuotationSettings(pool, token) {
  await staff(pool, token);
  const v = await readSettings(pool);
  const [services] = await pool.execute('SELECT id, name FROM services');
  const billing = Object.fromEntries(['company_name', 'account_name', 'bank_name', 'account_number', 'ifsc', 'gstin', 'address', 'phone', 'website'].map((k) => [k, typeof v.company_billing?.[k] === 'string' ? v.company_billing[k] : null]));
  const map = (o) => Object.fromEntries(Object.entries(o ?? {}).filter(([, x]) => Array.isArray(x)).map(([k, x]) => [k, strings(x)]));
  const stored = strings(v.quotation_terms?.terms);
  return {
    ratePerSqft: Number(v.quotation_pricing?.rate_per_sqft) || DEFAULT_RATE_PER_SQFT,
    upiId: v.payment_qr?.upi_id ?? null, instructions: v.payment_qr?.instructions ?? null, qrUrl: null,
    billing, terms: stored, serviceTerms: map(v.service_terms), serviceNames: Object.fromEntries(services.map((s) => [s.id, s.name])), serviceDeliverables: map(v.service_deliverables),
  };
}
async function upsertSetting(c, key, value) {
  await c.execute('INSERT INTO app_settings (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = UTC_TIMESTAMP(6)', [key, JSON.stringify(value)]);
}
async function superAdmin(c, token) {
  const a = await staff(c, token);
  if (!has(a, 'super_admin')) throw new Error('settings-admin-only');
  return a;
}
const opt = (n) => z.string().max(n).nullable().optional();
export async function saveQuotationSettings(pool, token, input) {
  const d = z.object({ ratePerSqft: z.number().min(1).max(100000), companyName: opt(160), accountName: opt(160), bankName: opt(160), accountNumber: opt(60), ifsc: opt(30), gstin: opt(30), address: opt(400), phone: opt(40), website: opt(160), terms: z.array(z.string().max(600)).max(40) }).strict().parse(input);
  await withTransaction(pool, async (c) => {
    await superAdmin(c, token);
    await upsertSetting(c, 'quotation_pricing', { rate_per_sqft: d.ratePerSqft });
    await upsertSetting(c, 'company_billing', { company_name: d.companyName || null, account_name: d.accountName || null, bank_name: d.bankName || null, account_number: d.accountNumber || null, ifsc: d.ifsc || null, gstin: d.gstin || null, address: d.address || null, phone: d.phone || null, website: d.website || null });
    await upsertSetting(c, 'quotation_terms', { terms: d.terms.map((t) => t.trim()).filter(Boolean) });
  });
  return getQuotationSettings(pool, token);
}
export async function saveServiceSetting(pool, token, input) {
  const d = z.object({ kind: z.enum(['terms', 'deliverables']), service: z.string().min(1).max(80), items: z.array(z.string().max(600)).max(40).nullable() }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    await superAdmin(c, token);
    const key = d.kind === 'terms' ? 'service_terms' : 'service_deliverables';
    const [rows] = await c.execute('SELECT value FROM app_settings WHERE `key` = ? FOR UPDATE', [key]);
    const value = { ...(rows[0] ? (typeof rows[0].value === 'string' ? JSON.parse(rows[0].value) : rows[0].value) : {}) };
    if (d.items === null) delete value[d.service];
    else value[d.service] = d.items.map((t) => t.trim()).filter(Boolean);
    await upsertSetting(c, key, value);
    return { ok: true };
  });
}

// ---------- Payment UPI / QR settings ----------
/** UPI details live under the same key as the Cloud CRM; the small QR image is kept inside the setting as base64. */
export async function readPaymentSettings(c) {
  const [rows] = await c.execute("SELECT `key`, value FROM app_settings WHERE `key` IN ('payment_qr','payment_settings')");
  const by = Object.fromEntries(rows.map((r) => [r.key, typeof r.value === 'string' ? JSON.parse(r.value) : r.value ?? {}]));
  const v = { ...by.payment_settings, ...by.payment_qr };
  const qr = v.hostinger_qr && typeof v.hostinger_qr.data === 'string' && ['image/png', 'image/jpeg'].includes(v.hostinger_qr.mime) ? `data:${v.hostinger_qr.mime};base64,${v.hostinger_qr.data}` : null;
  return { upiId: typeof v.upi_id === 'string' ? v.upi_id : null, instructions: typeof v.instructions === 'string' ? v.instructions : null, qrUrl: qr };
}
export async function getPaymentSettings(pool, token) {
  await staff(pool, token);
  return readPaymentSettings(pool);
}
export async function savePaymentSettings(pool, token, input) {
  const d = z.object({ upiId: z.string().trim().max(120).nullable().optional(), instructions: z.string().trim().max(1000).nullable().optional(), qr: z.object({ base64: z.string().max(1_500_000), contentType: z.enum(['image/png', 'image/jpeg']) }).strict().nullable().optional() }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    await superAdmin(c, token);
    const [rows] = await c.execute("SELECT value FROM app_settings WHERE `key` = 'payment_qr' FOR UPDATE");
    const current = rows[0] ? (typeof rows[0].value === 'string' ? JSON.parse(rows[0].value) : rows[0].value) : {};
    const next = { ...current, upi_id: d.upiId || null, instructions: d.instructions || null };
    if (d.qr) {
      const raw = d.qr.base64.includes(',') ? d.qr.base64.slice(d.qr.base64.indexOf(',') + 1) : d.qr.base64;
      const bytes = Buffer.from(raw, 'base64');
      const ok = d.qr.contentType === 'image/png' ? bytes.subarray(0, 4).toString('hex') === '89504e47' : bytes.subarray(0, 3).toString('hex') === 'ffd8ff';
      if (!ok || bytes.length > 1_000_000) throw new Error('qr-file-invalid');
      next.hostinger_qr = { mime: d.qr.contentType, data: bytes.toString('base64') };
    }
    await upsertSetting(c, 'payment_qr', next);
    return { ok: true };
  });
}

// ---------- Mail queue status (Super Admin) ----------
/** Lets the owner see why an event mail has not gone out, without opening the database. */
export async function getMailQueue(pool, token, configured = false) {
  return withTransaction(pool, async (c) => {
    await superAdmin(c, token);
    const [tables] = await c.execute("SHOW TABLES LIKE 'hostinger_lead_email_jobs'");
    if (tables.length === 0) {
      return { configured: configured === true, tableMissing: true, counts: { pending: 0, sent: 0, failed: 0 }, jobs: [] };
    }
    const [counts] = await c.execute('SELECT status, COUNT(*) AS n FROM hostinger_lead_email_jobs GROUP BY status');
    const [rows] = await c.execute('SELECT event_key, recipient, subject, status, attempts, created_at, sent_at, available_at FROM hostinger_lead_email_jobs ORDER BY created_at DESC LIMIT 40');
    const by = Object.fromEntries(counts.map((r) => [r.status, Number(r.n)]));
    return {
      configured: configured === true,
      tableMissing: false,
      counts: { pending: by.pending ?? 0, sent: by.sent ?? 0, failed: by.failed ?? 0 },
      jobs: rows.map((r) => ({
        eventKey: r.event_key,
        recipient: r.recipient,
        subject: r.subject,
        status: r.status,
        attempts: Number(r.attempts),
        createdAt: iso(r.created_at),
        sentAt: iso(r.sent_at),
        availableAt: iso(r.available_at),
      })),
    };
  });
}

/** Puts every permanently failed mail back in the queue so the dispatcher retries it. */
export async function retryMailJobs(pool, token) {
  return withTransaction(pool, async (c) => {
    await superAdmin(c, token);
    const [result] = await c.execute("UPDATE hostinger_lead_email_jobs SET status = 'pending', attempts = 0, available_at = UTC_TIMESTAMP(6) WHERE status = 'failed'");
    return { retried: Number(result.affectedRows ?? 0) };
  });
}
