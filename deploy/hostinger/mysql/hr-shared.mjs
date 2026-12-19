import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { resolveSession } from './auth.mjs';
import { queueLeadEmail } from './lead-email.mjs';

export const uuid = z.string().uuid();
export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const month = z.string().regex(/^\d{4}-\d{2}-01$/);
export const text = (max) => z.string().trim().max(max);
export const optText = (max) => z.string().trim().max(max).nullable().default(null).transform((v) => v || null);
export const money = z.number().finite().min(0).max(1e12);
// Pool returns DATETIME as UTC strings (timezone 'Z', dateStrings); accept Date objects too.
export const iso = (v) => (!v ? null : v instanceof Date ? v.toISOString() : new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(String(v)) ? String(v) : `${String(v).replace(' ', 'T')}Z`).toISOString());
export const day = (v) => (!v ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
export const num = (v) => (v === null || v === undefined ? null : Number(v));
export const STAFF = ['super_admin', 'sales_head', 'sales_executive', 'team_head', 'team_member', 'finance_head', 'finance_manager', 'finance_executive', 'hr_head', 'hr_executive'];
export const has = (a, ...r) => a.roles.some((x) => r.includes(x));
export const isSuper = (a) => has(a, 'super_admin');
export const isHr = (a) => has(a, 'super_admin', 'hr_head', 'hr_executive');
export const isHrHead = (a) => has(a, 'super_admin', 'hr_head');
export const isFinanceMember = (a) => has(a, 'finance_head', 'finance_manager', 'finance_executive');
export const isFinanceLead = (a) => has(a, 'super_admin', 'finance_head');
export const marks = (n) => Array.from({ length: n }, () => '?').join(',');
export const monthEnd = (m) => { const d = new Date(`${m}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 10); };
export const indiaNow = () => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  return { today: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
};

export async function staff(c, token) {
  const a = await resolveSession(c, token);
  if (!a) throw new Error('not-signed-in');
  if (!has(a, ...STAFF)) throw new Error('permission-denied');
  return a;
}

/** Mirrors the CRM hierarchy rule: downline, department headed, or head designation inside own team. Null = everyone. */
export async function teamScope(c, a) {
  if (isHr(a)) return null;
  const [people] = await c.execute('SELECT p.id, p.manager_id, p.department_id, d.is_head FROM profiles p LEFT JOIN designations d ON d.id = p.designation_id');
  const [heads] = await c.execute('SELECT id FROM departments WHERE head_id = ?', [a.id]);
  const me = people.find((p) => p.id === a.id);
  const ids = new Set(downlineOf(people, a.id));
  const depts = new Set(heads.map((d) => d.id));
  if (me?.is_head && me.department_id) depts.add(me.department_id);
  for (const p of people) if (p.department_id && depts.has(p.department_id)) ids.add(p.id);
  return ids;
}
export function downlineOf(people, id) {
  const out = new Set();
  let frontier = [id];
  while (frontier.length) {
    const next = [];
    for (const p of people) if (frontier.includes(p.manager_id) && !out.has(p.id) && p.id !== id) { out.add(p.id); next.push(p.id); }
    frontier = next;
  }
  return out;
}
export const canView = (scope, a, id) => id === a.id || scope === null || scope.has(id);
export const canManage = (scope, a, id) => isHr(a) ? true : id !== a.id && scope !== null && scope.has(id);
export async function visibleFilter(c, a, column) {
  const scope = await teamScope(c, a);
  if (scope === null) return { sql: '1=1', params: [] };
  const ids = [a.id, ...scope];
  return { sql: `${column} IN (${marks(ids.length)})`, params: ids };
}

export async function notifyUsers(c, ids, title, body, link = null) {
  const unique = [...new Set(ids.filter(Boolean))];
  for (const id of unique) await c.execute('INSERT INTO notifications (id,user_id,title,body,link,is_read) VALUES (?,?,?,?,?,0)', [randomUUID(), id, title.slice(0, 300), body, link]);
  if (!unique.length) return;
  const [rows] = await c.execute(`SELECT id,email FROM profiles WHERE is_active = 1 AND id IN (${marks(unique.length)})`, unique);
  const event = randomUUID();
  for (const r of rows) await queueLeadEmail(c, `hr:${event}:${r.id}`, r.email, title.slice(0, 300), body ?? title);
}
export async function usersWithRoles(c, roles) {
  const [rows] = await c.execute(`SELECT DISTINCT r.user_id FROM user_roles r JOIN profiles p ON p.id = r.user_id AND p.is_active = 1 WHERE r.role IN (${marks(roles.length)})`, roles);
  return rows.map((r) => r.user_id);
}
/** Serialize per-employee upserts on the profile row so a missing unique index cannot create duplicates. */
export async function lockPerson(c, id) {
  const [rows] = await c.execute('SELECT id FROM profiles WHERE id = ? FOR UPDATE', [id]);
  if (!rows[0]) throw new Error('employee-not-found');
}

// ---------- Permissions ----------
