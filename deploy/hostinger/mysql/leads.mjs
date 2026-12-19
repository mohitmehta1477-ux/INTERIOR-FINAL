import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { resolveSession, requireRole } from './auth.mjs';
import { withTransaction } from './transaction.mjs';
import { queueLeadEmail } from './lead-email.mjs';

const sales = ['super_admin', 'sales_head', 'sales_executive'];
const uuid = z.string().uuid();
const text = z.string().trim().max(4000).nullable();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((v) => {
  const parsed = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === v;
}).nullable();
const fields = z.object({
  name: z.string().trim().min(1).max(300), phone: text, email: z.union([z.string().trim().email().max(191), z.literal(''), z.null()]),
  city: text, project_type: z.enum(['modular_kitchen', 'wardrobe', 'full_home', 'office', 'renovation', 'other']),
  budget: z.number().finite().nonnegative().max(1e12).nullable(),
  area_sqft: z.number().finite().nonnegative().max(1e9).nullable().optional(),
  status: z.enum(['new', 'follow_up', 'interested', 'qualified', 'lost', 'cancelled']),
  source: text, notes: text, next_follow_up: date, requirement: text.optional(), assigned_to: uuid.optional(),
}).strict();
const columns = ['id','user_id','assigned_to','created_by','name','phone','email','city','project_type','budget','status','source','notes','next_follow_up','closed_at','lead_code','state','requirement','bhk','area_sqft','created_at','updated_at','layout_url','picture_url','pincode','address','property_type'];
const projection = columns.map((c) => `l.${c}`).join(', ');
const iso = (v) => v instanceof Date ? v.toISOString() : v;
const leadRow = (r) => Object.fromEntries(columns.map((k) => [k, ['budget', 'area_sqft'].includes(k) && r[k] !== null ? Number(r[k]) : iso(r[k] ?? null)]));

export async function leadActor(connection, token) {
  const actor = await resolveSession(connection, token);
  if (!actor) throw new Error('not-signed-in');
  requireRole(actor, sales);
  return actor;
}

// Resolve downline on the server; never trust client-provided visibility IDs.
export async function scope(connection, actor) {
  // Super Admin and the Sales Head see the whole sales pipeline; managers see themselves plus their reporting chain.
  if (actor.roles.includes('super_admin') || actor.roles.includes('sales_head')) return null;
  const [people] = await connection.execute('SELECT id, manager_id FROM profiles WHERE is_active = 1');
  const ids = new Set([actor.id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of people) if (ids.has(p.manager_id) && !ids.has(p.id)) { ids.add(p.id); changed = true; }
  }
  return [...ids];
}
export function visibility(ids) {
  if (ids === null) return { sql: '1 = 1', params: [] };
  return { sql: `l.assigned_to IN (${ids.map(() => '?').join(',')})`, params: ids };
}
export async function accessible(connection, actor, id, lock = false) {
  const filter = visibility(await scope(connection, actor));
  const [rows] = await connection.execute(`SELECT ${projection} FROM leads l WHERE l.id = ? AND ${filter.sql}${lock ? ' FOR UPDATE' : ''}`, [id, ...filter.params]);
  if (!rows[0]) throw new Error('lead-not-found');
  return rows[0];
}

export async function listLeads(pool, token) {
  const actor = await leadActor(pool, token);
  const filter = visibility(await scope(pool, actor));
  const [rows] = await pool.execute(`SELECT ${projection} FROM leads l WHERE ${filter.sql} ORDER BY l.created_at DESC, l.id` , filter.params);
  return rows.map(leadRow);
}

async function audit(connection, actor, lead, action, field = null, before = null, after = null) {
  await connection.execute('INSERT INTO audit_logs (id, actor_id, entity_type, entity_id, entity_label, action, field_name, old_value, new_value) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [randomUUID(), actor.id, 'lead', lead.id, lead.name, action, field, before === null ? null : String(before), after === null ? null : String(after)]);
}

export async function assignmentCandidates(connection, actor) {
  const ids = await scope(connection, actor);
  const [rows] = await connection.execute("SELECT p.id, p.full_name FROM profiles p WHERE p.is_active = 1 AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = p.id AND r.role IN ('sales_executive', 'sales_head')) ORDER BY p.id");
  return rows.filter((p) => ids === null || ids.includes(p.id));
}

export async function createLead(pool, token, input) {
  const data = fields.parse(input);
  if (!['new', 'follow_up', 'interested'].includes(data.status)) throw new Error('lead-stage-refused');
  return withTransaction(pool, async (connection) => {
    const actor = await leadActor(connection, token);
    // Serialize creation against a stable row set, so simultaneous duplicate
    // enquiries cannot pick different original owners. No new CRM schema needed.
    await connection.execute('SELECT id FROM profiles ORDER BY id FOR UPDATE');
    const phone = (data.phone ?? '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
    const email = (data.email ?? '').trim().toLowerCase();
    // A locking read sees the latest committed rows, not the snapshot opened
    // during session verification under InnoDB REPEATABLE READ.
    const [existing] = await connection.execute('SELECT id, assigned_to, phone, email FROM leads ORDER BY created_at, id FOR UPDATE');
    const original = existing.find((r) => (phone && (r.phone ?? '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '') === phone) || (email && (r.email ?? '').trim().toLowerCase() === email));
    let owner = original?.assigned_to;
    if (!owner) {
      const candidates = await assignmentCandidates(connection, actor);
      if (data.assigned_to && data.assigned_to !== actor.id) {
        if (!actor.roles.some((r) => ['super_admin', 'sales_head'].includes(r)) || !candidates.some((p) => p.id === data.assigned_to)) throw new Error('permission-denied');
        owner = data.assigned_to;
      } else if (actor.roles.includes('sales_executive')) owner = actor.id;
      else {
        const counts = new Map(candidates.map((p) => [p.id, 0]));
        for (const row of existing) if (counts.has(row.assigned_to)) counts.set(row.assigned_to, counts.get(row.assigned_to) + 1);
        candidates.sort((a, b) => counts.get(a.id) - counts.get(b.id) || a.id.localeCompare(b.id));
        owner = candidates[0]?.id;
      }
    }
    if (!owner) throw new Error('sales-assignment-unavailable');
    const id = randomUUID();
    const values = { ...data, status: data.status === 'new' ? 'follow_up' : data.status, assigned_to: owner, user_id: actor.id, created_by: actor.id, id };
    const keys = Object.keys(values);
    await connection.execute(`INSERT INTO leads (${keys.map((k) => `\`${k}\``).join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map((k) => values[k]));
    await audit(connection, actor, values, 'created');
    // A duplicate may belong to another executive: acknowledge creation without
    // reading the original lead or its owner's details back to this caller.
    const [rows] = await connection.execute(`SELECT ${projection} FROM leads l WHERE l.id = ?`, [id]);
    return leadRow(rows[0]);
  });
}

export async function updateLead(pool, token, input) {
  const { id, changes } = z.object({ id: uuid, changes: fields.partial().strict() }).strict().parse(input);
  return withTransaction(pool, async (connection) => {
    const actor = await leadActor(connection, token);
    const before = await accessible(connection, actor, id, true);
    if (before.status === 'lost' && !(actor.roles.includes('super_admin') && changes.status === 'follow_up')) throw new Error('lead-frozen');
    if (changes.status && changes.status !== before.status && (changes.status === 'qualified' || before.status === 'qualified' || changes.status === 'cancelled')) throw new Error('lead-stage-refused');
    if (changes.status === 'lost' && before.status !== 'lost' && !/Marked dead — reason:\s*\S/.test(changes.notes ?? '')) throw new Error('lead-reason-required');
    if (changes.assigned_to && changes.assigned_to !== before.assigned_to) {
      if (!actor.roles.some((r) => ['super_admin', 'sales_head'].includes(r))) throw new Error('permission-denied');
      if (!(await assignmentCandidates(connection, actor)).some((p) => p.id === changes.assigned_to)) throw new Error('permission-denied');
    }
    const keys = Object.keys(changes);
    if (keys.length) {
      const closing = changes.status === 'lost';
      const reopening = before.status === 'lost' && changes.status === 'follow_up';
      await connection.execute(`UPDATE leads SET ${keys.map((k) => `\`${k}\` = ?`).join(',')}, updated_at = UTC_TIMESTAMP(6)${closing ? ', closed_at = UTC_TIMESTAMP(6), next_follow_up = NULL' : reopening ? ', closed_at = NULL' : ''} WHERE id = ?`, [...keys.map((k) => changes[k]), id]);
      for (const key of keys) if (String(before[key] ?? '') !== String(changes[key] ?? '')) await audit(connection, actor, before, 'updated', key, before[key] ?? null, changes[key] ?? null);
      if (closing && before.status !== 'lost') await queueLeadEmail(connection, `closure-${id}-${randomUUID()}`, before.email, 'Thank you for considering Interior Home Expert', `Dear ${before.name},\nThank you for reaching out and sharing your ideas with our team. We understand that the timing may not be right at the moment. Whenever you are ready to plan your space, we would be happy to help. Simply reply to this email.\nWarm regards,\nInterior Home Expert`);
    }
    const [rows] = await connection.execute(`SELECT ${projection} FROM leads l WHERE l.id = ?`, [id]);
    return leadRow(rows[0]);
  });
}

export async function deleteLead(pool, token, input) {
  const id = uuid.parse(input.id);
  return withTransaction(pool, async (connection) => {
    const actor = await leadActor(connection, token);
    requireRole(actor, ['super_admin']);
    const before = await accessible(connection, actor, id, true);
    const [linked] = await connection.execute('SELECT id FROM quotations WHERE lead_id = ? UNION ALL SELECT id FROM projects WHERE lead_id = ? LIMIT 1', [id, id]);
    if (linked.length) throw new Error('lead-linked-records');
    await connection.execute('DELETE FROM lead_activities WHERE lead_id = ?', [id]);
    await connection.execute('DELETE FROM hostinger_lead_files WHERE lead_id = ?', [id]);
    await connection.execute('DELETE FROM leads WHERE id = ?', [id]);
    await audit(connection, actor, before, 'deleted');
    return { ok: true };
  });
}

export async function listActivities(pool, token, input = {}) {
  const { leadId } = z.object({ leadId: uuid.optional() }).strict().parse(input);
  const actor = await leadActor(pool, token);
  const filter = visibility(await scope(pool, actor));
  const [rows] = await pool.execute(`SELECT a.id, a.lead_id, a.user_id, a.activity_type, a.outcome, a.notes, a.duration_minutes, a.scheduled_for, a.completed_at, a.created_at FROM lead_activities a JOIN leads l ON l.id = a.lead_id WHERE ${filter.sql}${leadId ? ' AND l.id = ?' : ''} ORDER BY a.completed_at DESC`, [...filter.params, ...(leadId ? [leadId] : [])]);
  return rows.map((r) => ({ ...r, completed_at: iso(r.completed_at), created_at: iso(r.created_at), duration_minutes: r.duration_minutes === null ? null : Number(r.duration_minutes) }));
}

export async function logLeadActivity(pool, token, input) {
  const data = z.object({ lead_id: uuid, activity_type: z.enum(['call', 'whatsapp', 'meeting']), notes: z.string().trim().min(1).max(4000), outcome: text, duration_minutes: z.null().optional(), nextFollowUp: date.optional() }).strict().parse(input);
  return withTransaction(pool, async (connection) => {
    const actor = await leadActor(connection, token);
    const lead = await accessible(connection, actor, data.lead_id, true);
    if (['lost', 'qualified', 'cancelled'].includes(lead.status)) throw new Error('lead-frozen');
    const id = randomUUID();
    await connection.execute('INSERT INTO lead_activities (id, lead_id, user_id, activity_type, outcome, notes, duration_minutes, completed_at) VALUES (?, ?, ?, ?, ?, ?, NULL, UTC_TIMESTAMP(6))', [id, lead.id, actor.id, data.activity_type, data.outcome, data.notes]);
    if (data.nextFollowUp !== undefined) await connection.execute('UPDATE leads SET next_follow_up = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [data.nextFollowUp, lead.id]);
    if (data.nextFollowUp) await queueLeadEmail(connection, `followup-${id}`, lead.email, `Your follow-up on ${data.nextFollowUp} — Interior Home Expert`, `Hello ${lead.name},\nYour next follow-up with Interior Home Expert is scheduled for ${data.nextFollowUp}. Our team will reach out then. You can reply with any questions.\nInterior Home Expert`);
    await audit(connection, actor, lead, 'activity_logged', 'next_follow_up', lead.next_follow_up, data.nextFollowUp ?? null);
    const [rows] = await connection.execute('SELECT id, lead_id, user_id, activity_type, outcome, notes, duration_minutes, scheduled_for, completed_at, created_at FROM lead_activities WHERE id = ?', [id]);
    return { ...rows[0], completed_at: iso(rows[0].completed_at), created_at: iso(rows[0].created_at) };
  });
}

export async function listLeadAudit(pool, token, input = {}) {
  const { entityId, limit } = z.object({ entityId: uuid.optional(), limit: z.number().int().min(1).max(500).default(200) }).strict().parse(input);
  const actor = await leadActor(pool, token);
  const filter = visibility(await scope(pool, actor));
  const [rows] = await pool.execute(`SELECT a.id, a.actor_id, a.entity_type, a.entity_id, a.entity_label, a.action, a.field_name, a.old_value, a.new_value, a.created_at FROM audit_logs a JOIN leads l ON l.id = a.entity_id WHERE a.entity_type = 'lead' AND ${filter.sql}${entityId ? ' AND l.id = ?' : ''} ORDER BY a.created_at DESC LIMIT ${limit}`, [...filter.params, ...(entityId ? [entityId] : [])]);
  return rows.map((r) => ({ ...r, created_at: iso(r.created_at) }));
}

export async function readLeadFile(pool, token, input) {
  const { fileId } = z.object({ fileId: uuid }).strict().parse(input);
  const actor = await leadActor(pool, token);
  const [files] = await pool.execute('SELECT lead_id, name, mime, bytes FROM hostinger_lead_files WHERE id = ?', [fileId]);
  if (!files[0]) throw new Error('lead-not-found');
  await accessible(pool, actor, files[0].lead_id);
  return { name: files[0].name, mime: files[0].mime, data: files[0].bytes.toString('base64') };
}

export async function listLeadNotifications(pool, token) {
  const actor = await leadActor(pool, token);
  const [rows] = await pool.execute('SELECT id,title,body,link,is_read,created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50', [actor.id]);
  return rows.map((r) => ({ ...r, created_at: iso(r.created_at) }));
}