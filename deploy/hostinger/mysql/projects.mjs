/** Node-only. Hostinger project visibility and payment-stage readback. Read-only slice. */
import { z } from 'zod';
import { resolveSession } from './auth.mjs';
import { scope } from './leads.mjs';

const ALL = ['super_admin', 'finance_head', 'finance_manager', 'finance_executive'];
const MONEY = [...ALL, 'sales_head', 'sales_executive'];
const iso = (v) => (v ? new Date(v).toISOString() : null);
const day = (v) => (v ? (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)) : null);

export async function actorFor(c, token) {
  const actor = await resolveSession(c, token);
  if (!actor) throw new Error('not-signed-in');
  if (actor.roles.length === 0 || actor.roles.every((r) => r === 'customer' || r === 'vendor')) throw new Error('permission-denied');
  return actor;
}

/** Server-side visibility filter; projects alias `p`, leads alias `l`. */
export async function filterFor(c, actor) {
  if (actor.roles.some((r) => ALL.includes(r))) return { sql: '1 = 1', params: [] };
  const parts = ['p.owner_id = ?', 'EXISTS (SELECT 1 FROM project_members m WHERE m.project_id = p.id AND m.user_id = ?)', 'EXISTS (SELECT 1 FROM departments d WHERE d.id = p.department_id AND d.head_id = ?)'];
  const params = [actor.id, actor.id, actor.id];
  if (actor.roles.some((r) => r === 'sales_head' || r === 'sales_executive')) {
    const ids = await scope(c, actor);
    if (ids === null) return { sql: '1 = 1', params: [] };
    parts.push(`l.assigned_to IN (${ids.map(() => '?').join(',')})`);
    params.push(...ids);
  }
  return { sql: `(${parts.join(' OR ')})`, params };
}

const canSeeMoney = (actor) => actor.roles.some((r) => MONEY.includes(r));

function shape(row, money) {
  return {
    id: row.id, name: row.name, status: row.status, customer_name: row.customer_name,
    lead_id: row.lead_id, quotation_id: row.quotation_id, parent_project_id: row.parent_project_id,
    kind: row.parent_project_id ? 'execution' : 'design',
    department_name: row.department_name ?? null, owner_name: row.owner_name ?? null,
    awaiting_construction_head: Boolean(row.awaiting_construction_head),
    start_date: day(row.start_date), end_date: day(row.end_date),
    created_at: iso(row.created_at), updated_at: iso(row.updated_at),
    pending_stages: Number(row.pending_stages ?? 0), paid_stages: Number(row.paid_stages ?? 0),
    ...(money ? { total_amount: String(row.total_amount), advance_paid: String(row.advance_paid) } : {}),
  };
}

const SELECT = `SELECT p.id,p.name,p.status,p.customer_name,p.lead_id,p.quotation_id,p.parent_project_id,p.awaiting_construction_head,p.start_date,p.end_date,p.created_at,p.updated_at,p.total_amount,p.advance_paid,
 d.name department_name, o.full_name owner_name,
 (SELECT COUNT(*) FROM project_payments s WHERE s.project_id = p.id AND s.status = 'pending') pending_stages,
 (SELECT COUNT(*) FROM project_payments s WHERE s.project_id = p.id AND s.status = 'paid') paid_stages
 FROM projects p JOIN leads l ON l.id = p.lead_id LEFT JOIN departments d ON d.id = p.department_id LEFT JOIN profiles o ON o.id = p.owner_id`;

export async function listProjects(pool, token) {
  const actor = await actorFor(pool, token);
  const f = await filterFor(pool, actor);
  const [rows] = await pool.execute(`${SELECT} WHERE ${f.sql} ORDER BY p.created_at DESC, p.id LIMIT 500`, f.params);
  const money = canSeeMoney(actor);
  return { canSeeMoney: money, projects: rows.map((r) => shape(r, money)) };
}

export async function readProject(pool, token, input) {
  const { projectId } = z.object({ projectId: z.string().uuid() }).strict().parse(input);
  const actor = await actorFor(pool, token);
  const f = await filterFor(pool, actor);
  const [rows] = await pool.execute(`${SELECT} WHERE p.id = ? AND ${f.sql}`, [projectId, ...f.params]);
  if (!rows[0]) throw new Error('project-not-found');
  const money = canSeeMoney(actor);
  const p = rows[0];
  const [stages] = await pool.execute('SELECT id,stage,amount,status,due_date,paid_at FROM project_payments WHERE project_id = ? ORDER BY created_at, id', [projectId]);
  // Professional numbers only; personal contacts live in a separate table never read here.
  const [members] = await pool.execute('SELECT pr.id,pr.full_name,pr.phone,m.role_note FROM project_members m JOIN profiles pr ON pr.id = m.user_id WHERE m.project_id = ? AND pr.is_active = 1 ORDER BY pr.full_name', [projectId]);
  const related = [];
  if (p.parent_project_id) related.push(p.parent_project_id);
  const [kids] = await pool.execute('SELECT id FROM projects WHERE parent_project_id = ?', [projectId]);
  related.push(...kids.map((k) => k.id));
  let linked = [];
  if (related.length) {
    const [lr] = await pool.execute(`${SELECT} WHERE p.id IN (${related.map(() => '?').join(',')}) AND ${f.sql}`, [...related, ...f.params]);
    linked = lr.map((r) => shape(r, money));
  }
  return {
    canSeeMoney: money,
    project: shape(p, money),
    stages: stages.map((s) => ({ id: s.id, stage: s.stage, status: s.status, due_date: day(s.due_date), paid_at: iso(s.paid_at), ...(money ? { amount: String(s.amount) } : {}) })),
    members: members.map((m) => ({ id: m.id, full_name: m.full_name, phone: m.phone ?? null, role_note: m.role_note ?? null })),
    linked,
  };
}
