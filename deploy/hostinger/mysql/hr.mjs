import { assertOpenPeriod, assertAttendanceEditable } from './payroll-lock.mjs';
/** Node-only HR, team, permission, target, service and refund operations.
 * Every visibility and write rule is decided here from the server session; the browser only sends ids and values. */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withTransaction } from './transaction.mjs';
import { queueLeadEmail } from './lead-email.mjs';
import { normalizeEmployeePhone, isValidEmployeePhone } from '../../../src/lib/crm/phone-validation.mjs';
import { createHash } from 'node:crypto';
import { salaryDetailsSchema, salaryTotals } from '../../../src/lib/crm/salary-details.mjs';
import { salesPosition, validSalesParent } from '../../../src/lib/crm/sales-position.mjs';
import { syncSalesReporting, assertSalesReporting } from './sales-hierarchy.mjs';
import { assertLeaveBalance, lateMarker, syncLeaveAttendance } from './hr-payroll.mjs';
import { uuid, date, month, text, optText, money, iso, day, num, STAFF, has, isSuper, isHr, isHrHead, monthEnd, indiaNow, staff, teamScope, canView, canManage, visibleFilter, notifyUsers, usersWithRoles, lockPerson } from './hr-shared.mjs';
const MODULES = ['leads', 'quotations', 'payments', 'projects', 'followups', 'team', 'performance', 'hrms', 'audit', 'settings'];
const ACTIONS = ['view', 'create', 'edit', 'delete', 'export'];
const permShape = (r) => ({ id: r.id, user_id: r.user_id, module: r.module, action: r.action, granted_by: r.granted_by, expires_at: iso(r.expires_at), note: r.note, created_at: iso(r.created_at) });
const PERM_SQL = 'SELECT id,user_id,module,action,granted_by,expires_at,note,created_at FROM user_permissions';
async function canGrant(c, a, target) {
  if (isSuper(a)) return true;
  if (target === a.id) return false;
  const [rows] = await c.execute('SELECT p.manager_id, p.department_id, d.head_id, g.department_id gd, EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id = p.id AND r.role = \'super_admin\') target_super FROM profiles p LEFT JOIN departments d ON d.id = p.department_id JOIN profiles g ON g.id = ? WHERE p.id = ?', [a.id, target]);
  const t = rows[0];
  if (!t) return false;
  if (t.manager_id === a.id || t.head_id === a.id) return true;
  return has(a, 'team_head', 'sales_head', 'finance_head') && t.gd && t.gd === t.department_id && !t.target_super;
}
export async function listMyPermissions(pool, token) {
  const a = await staff(pool, token);
  const [rows] = await pool.execute(`${PERM_SQL} WHERE user_id = ? AND (expires_at IS NULL OR expires_at > UTC_TIMESTAMP(6))`, [a.id]);
  return rows.map(permShape);
}
export async function listPermissions(pool, token) {
  const a = await staff(pool, token);
  const [rows] = await pool.execute(`${PERM_SQL} ORDER BY created_at DESC LIMIT 2000`);
  const out = [];
  for (const r of rows) if (r.user_id === a.id || await canGrant(pool, a, r.user_id)) out.push(permShape(r));
  return out;
}
const permKey = z.object({ user_id: uuid, module: z.enum(MODULES), action: z.enum(ACTIONS) });
export async function grantPermission(pool, token, input) {
  const d = permKey.extend({ expires_at: z.string().datetime({ offset: true }).nullable().default(null), note: optText(500) }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!await canGrant(c, a, d.user_id)) throw new Error('permission-denied');
    await lockPerson(c, d.user_id);
    const expires = d.expires_at ? new Date(d.expires_at).toISOString().slice(0, 23).replace('T', ' ') : null;
    const [found] = await c.execute('SELECT id FROM user_permissions WHERE user_id = ? AND module = ? AND action = ?', [d.user_id, d.module, d.action]);
    if (found[0]) await c.execute('UPDATE user_permissions SET expires_at = ?, note = ?, granted_by = ?, updated_at = UTC_TIMESTAMP(6) WHERE user_id = ? AND module = ? AND action = ?', [expires, d.note, a.id, d.user_id, d.module, d.action]);
    else await c.execute('INSERT INTO user_permissions (id,user_id,module,action,expires_at,note,granted_by) VALUES (?,?,?,?,?,?,?)', [randomUUID(), d.user_id, d.module, d.action, expires, d.note, a.id]);
    return { ok: true };
  });
}
export async function revokePermission(pool, token, input) {
  const d = permKey.strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!await canGrant(c, a, d.user_id)) throw new Error('permission-denied');
    await c.execute('DELETE FROM user_permissions WHERE user_id = ? AND module = ? AND action = ?', [d.user_id, d.module, d.action]);
    return { ok: true };
  });
}

// ---------- Org: departments, designations, employees ----------
export async function saveDepartment(pool, token, input) {
  const d = z.object({ id: uuid.optional(), name: text(200).min(1).optional(), description: optText(2000).optional(), head_id: uuid.nullable().optional() }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!isHrHead(a)) throw new Error('permission-denied');
    if (d.head_id) await lockPerson(c, d.head_id);
    if (!d.id) {
      if (!d.name) throw new Error('name-required');
      const id = randomUUID();
      await c.execute('INSERT INTO departments (id,name,description,head_id) VALUES (?,?,?,?)', [id, d.name, d.description ?? null, d.head_id ?? null]);
      return { id };
    }
    const sets = [], params = [];
    for (const k of ['name', 'description', 'head_id']) if (d[k] !== undefined) { sets.push(`${k} = ?`); params.push(d[k]); }
    if (sets.length) {
      const [r] = await c.execute(`UPDATE departments SET ${sets.join(', ')}, updated_at = UTC_TIMESTAMP(6) WHERE id = ?`, [...params, d.id]);
      if (!r.affectedRows) throw new Error('record-not-found');
    }
    await syncSalesReporting(c, d.id);
    return { id: d.id };
  });
}
export async function deleteDepartment(pool, token, input) {
  const { id } = z.object({ id: uuid }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!isHrHead(a)) throw new Error('permission-denied');
    const [used] = await c.execute('SELECT (SELECT COUNT(*) FROM profiles WHERE department_id = ?) + (SELECT COUNT(*) FROM designations WHERE department_id = ?) + (SELECT COUNT(*) FROM projects WHERE department_id = ?) n', [id, id, id]);
    if (Number(used[0].n)) throw new Error('record-in-use');
    await c.execute('DELETE FROM departments WHERE id = ?', [id]);
    return { ok: true };
  });
}
const designationInput = z.object({
  title: text(200).min(1), level: optText(100), department_id: uuid.nullable().default(null), description: optText(2000),
  is_head: z.boolean().default(false), reports_to_designation_id: uuid.nullable().default(null),
  default_role: z.enum(STAFF.filter((r) => r !== 'super_admin')).nullable().default(null),
});
async function validateDesignation(c, id, d) {
  if (d.reports_to_designation_id && d.reports_to_designation_id === id) throw new Error('designation-self-report');
  const [dept] = d.department_id ? await c.execute('SELECT name FROM departments WHERE id = ?', [d.department_id]) : [[]];
  if (d.department_id && !dept[0]) throw new Error('department-not-found');
  const sales = String(dept[0]?.name ?? '').trim().toLowerCase() === 'sales';
  if (d.reports_to_designation_id) {
    const [p] = await c.execute('SELECT title, is_head, default_role, department_id FROM designations WHERE id = ?', [d.reports_to_designation_id]);
    if (!p[0]) throw new Error('designation-not-found');
    if (sales && (p[0].department_id !== d.department_id || !validSalesParent(salesPosition(d), salesPosition({ ...p[0], is_head: Boolean(p[0].is_head) })))) throw new Error('designation-sales-levels');
  }
  if (sales && d.is_head) {
    const [others] = await c.execute('SELECT id FROM designations WHERE department_id = ? AND is_head = 1 AND id <> ?', [d.department_id, id]);
    if (others[0]) throw new Error('designation-sales-head');
  }
}
export async function saveDesignation(pool, token, input) {
  const raw = z.object({ id: uuid.optional() }).passthrough().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!isHrHead(a)) throw new Error('permission-denied');
    let id = raw.id, d;
    if (id) {
      const [cur] = await c.execute('SELECT title,level,department_id,description,is_head,reports_to_designation_id,default_role FROM designations WHERE id = ? FOR UPDATE', [id]);
      if (!cur[0]) throw new Error('designation-not-found');
      const { id: _ignored, ...changes } = raw;
      d = designationInput.parse({ ...cur[0], is_head: Boolean(cur[0].is_head), ...designationInput.partial().strict().parse(changes) });
    } else {
      const { id: _ignored, ...fields } = raw;
      d = designationInput.strict().parse(fields);
      id = randomUUID();
    }
    await validateDesignation(c, id, d);
    await c.execute('INSERT INTO designations (id,title,level,department_id,description,is_head,reports_to_designation_id,default_role) VALUES (?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE title=VALUES(title),level=VALUES(level),department_id=VALUES(department_id),description=VALUES(description),is_head=VALUES(is_head),reports_to_designation_id=VALUES(reports_to_designation_id),default_role=VALUES(default_role),updated_at=UTC_TIMESTAMP(6)',
      [id, d.title, d.level, d.department_id, d.description, d.is_head ? 1 : 0, d.reports_to_designation_id, d.default_role]);
    await c.execute('UPDATE profiles SET designation=? WHERE designation_id=?', [d.title, id]);
    await syncSalesReporting(c, d.department_id);
    return { id };
  });
}
export async function deleteDesignation(pool, token, input) {
  const { id } = z.object({ id: uuid }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!isHrHead(a)) throw new Error('permission-denied');
    const [used] = await c.execute('SELECT (SELECT COUNT(*) FROM profiles WHERE designation_id = ?) + (SELECT COUNT(*) FROM designations WHERE reports_to_designation_id = ?) n', [id, id]);
    if (Number(used[0].n)) throw new Error('record-in-use');
    await c.execute('DELETE FROM designations WHERE id = ?', [id]);
    return { ok: true };
  });
}

const profileChanges = z.object({
  full_name: text(300).min(1).optional(), employee_code: optText(100).optional(), designation: optText(200).optional(),
  phone: z.preprocess((v) => (v === null || v === '' ? undefined : v), z.string().transform(normalizeEmployeePhone).refine(isValidEmployeePhone, 'invalid-phone').optional()), is_active: z.boolean().optional(),
  manager_locked: z.boolean().optional(), manager_id: uuid.nullable().optional(), department_id: uuid.nullable().optional(),
  joined_on: date.optional(), company: optText(300).optional(),
}).strict();
export async function updateEmployee(pool, token, input) {
  const { id, changes } = z.object({ id: uuid, changes: profileChanges }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    const [rows] = await c.execute('SELECT id, manager_id, department_id, EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id = profiles.id AND r.role = \'super_admin\') target_super FROM profiles WHERE id = ? FOR UPDATE', [id]);
    const t = rows[0];
    if (!t) throw new Error('employee-not-found');
    const admin = isSuper(a), hr = isHr(a), self = id === a.id, directHead = t.manager_id === a.id;
    if (!admin && !hr && !self && !directHead) throw new Error('permission-denied');
    if (!admin && t.target_super) throw new Error('permission-denied');
    const hierarchy = ['department_id', 'manager_id', 'manager_locked'].some((k) => changes[k] !== undefined);
    if (hr && !isHrHead(a) && (hierarchy || changes.is_active !== undefined)) throw new Error('permission-denied');
    if (self && !admin && hierarchy) throw new Error('self-hierarchy-refused');
    if (!admin && !hr && changes.is_active !== undefined) throw new Error('permission-denied');
    if (changes.manager_id) {
      if (changes.manager_id === id) throw new Error('self-hierarchy-refused');
      const [m] = await c.execute('SELECT id FROM profiles WHERE id = ? AND is_active = 1', [changes.manager_id]);
      if (!m[0]) throw new Error('employee-not-found');
    }
    const keys = Object.keys(changes);
    if (keys.length) await c.execute(`UPDATE profiles SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = UTC_TIMESTAMP(6) WHERE id = ?`, [...keys.map((k) => typeof changes[k] === 'boolean' ? (changes[k] ? 1 : 0) : changes[k]), id]);
    if (changes.manager_id !== undefined) await assertSalesReporting(c, id, changes.manager_id);
    if (changes.department_id !== undefined || changes.designation !== undefined || changes.is_active !== undefined) {
      await syncSalesReporting(c, changes.department_id === undefined ? t.department_id : changes.department_id);
      if (changes.department_id !== undefined && changes.department_id !== t.department_id) await syncSalesReporting(c, t.department_id);
    }
    await c.execute('INSERT INTO audit_logs (id,actor_id,entity_type,entity_id,entity_label,action,field_name,new_value) VALUES (?,?,?,?,?,?,?,?)', [randomUUID(), a.id, 'profile', id, null, 'update', keys.join(',').slice(0, 300) || null, null]);
    return { ok: true };
  });
}
export async function setRoles(pool, token, input) {
  const d = z.object({ userId: uuid, roles: z.array(z.enum(STAFF)).max(10) }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!isSuper(a)) throw new Error('permission-denied');
    if (d.userId === a.id) throw new Error('self-role-refused');
    await lockPerson(c, d.userId);
    await c.execute("DELETE FROM user_roles WHERE user_id = ? AND role NOT IN ('customer','vendor')", [d.userId]);
    for (const role of new Set(d.roles)) await c.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)', [randomUUID(), d.userId, role]);
    await c.execute('INSERT INTO audit_logs (id,actor_id,entity_type,entity_id,action,field_name,new_value) VALUES (?,?,?,?,?,?,?)', [randomUUID(), a.id, 'profile', d.userId, 'update', 'roles', [...new Set(d.roles)].join(',')]);
    return { ok: true };
  });
}

// ---------- Targets & services ----------
export async function listTargets(pool, token, input) {
  const { month: m } = z.object({ month }).strict().parse(input);
  const a = await staff(pool, token);
  const f = await visibleFilter(pool, a, 'user_id');
  const [rows] = await pool.execute(`SELECT id,user_id,period_month,revenue_target,lead_target FROM sales_targets WHERE period_month = ? AND ${f.sql}`, [m, ...f.params]);
  return rows.map((r) => ({ id: r.id, user_id: r.user_id, period_month: day(r.period_month), revenue_target: num(r.revenue_target), lead_target: num(r.lead_target) }));
}
export async function setTarget(pool, token, input) {
  const d = z.object({ user_id: uuid, period_month: month, revenue_target: money, lead_target: z.number().int().min(0).max(1e6) }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!isSuper(a) && !canManage(await teamScope(c, a), a, d.user_id)) throw new Error('permission-denied');
    if (!isSuper(a) && d.user_id === a.id) throw new Error('permission-denied');
    await lockPerson(c, d.user_id);
    const [found] = await c.execute('SELECT id FROM sales_targets WHERE user_id = ? AND period_month = ?', [d.user_id, d.period_month]);
    if (found[0]) await c.execute('UPDATE sales_targets SET revenue_target = ?, lead_target = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [d.revenue_target, d.lead_target, found[0].id]);
    else await c.execute('INSERT INTO sales_targets (id,user_id,period_month,revenue_target,lead_target,created_by) VALUES (?,?,?,?,?,?)', [randomUUID(), d.user_id, d.period_month, d.revenue_target, d.lead_target, a.id]);
    return { ok: true };
  });
}
export async function saveService(pool, token, input) {
  const d = z.object({ id: uuid.optional(), name: text(300).min(1), department_id: uuid.nullable().default(null), default_amount: money, is_active: z.boolean() }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!has(a, 'super_admin', 'sales_head')) throw new Error('permission-denied');
    if (d.id) {
      const [r] = await c.execute('UPDATE services SET name = ?, department_id = ?, default_amount = ?, is_active = ? WHERE id = ?', [d.name, d.department_id, d.default_amount, d.is_active ? 1 : 0, d.id]);
      if (!r.affectedRows) throw new Error('record-not-found');
      return { id: d.id };
    }
    const id = randomUUID();
    await c.execute('INSERT INTO services (id,name,department_id,default_amount,is_active) VALUES (?,?,?,?,?)', [id, d.name, d.department_id, d.default_amount, d.is_active ? 1 : 0]);
    return { id };
  });
}
export async function deleteService(pool, token, input) {
  const { id } = z.object({ id: uuid }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!has(a, 'super_admin', 'sales_head')) throw new Error('permission-denied');
    // Quotations keep a copy of their items, so a used service is deactivated instead of losing history.
    const [used] = await c.execute("SELECT COUNT(*) n FROM quotations WHERE JSON_SEARCH(items, 'one', ?) IS NOT NULL", [id]);
    if (Number(used[0].n)) await c.execute('UPDATE services SET is_active = 0 WHERE id = ?', [id]);
    else await c.execute('DELETE FROM services WHERE id = ?', [id]);
    return { ok: true, deactivated: Boolean(Number(used[0].n)) };
  });
}

// ---------- Attendance ----------
const attShape = (r) => ({ id: r.id, user_id: r.user_id, work_date: day(r.work_date), status: r.status, check_in: r.check_in, check_out: r.check_out, notes: r.notes, approved_at: iso(r.approved_at), approved_by: r.approved_by });
const ATT = 'SELECT id,user_id,work_date,status,check_in,check_out,notes,approved_at,approved_by FROM attendance';
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/).nullable().default(null);
export async function listAttendance(pool, token, input) {
  const { month: m } = z.object({ month }).strict().parse(input);
  const a = await staff(pool, token);
  const f = await visibleFilter(pool, a, 'user_id');
  const [rows] = await pool.execute(`${ATT} WHERE work_date >= ? AND work_date < ? AND ${f.sql} ORDER BY work_date DESC LIMIT 5000`, [m, monthEnd(m), ...f.params]);
  const late = await lateMarker(pool);
  return rows.map((r) => ({ ...attShape(r), late: late(r.user_id, r) }));
}
export async function markAttendance(pool, token, input) {
  const d = z.object({ user_id: uuid, work_date: date, status: z.enum(['present', 'absent', 'half_day', 'leave', 'holiday', 'week_off', 'work_from_home']), check_in: time, check_out: time, notes: optText(1000) }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    const scope = await teamScope(c, a);
    if (!canView(scope, a, d.user_id)) throw new Error('permission-denied');
    await lockPerson(c, d.user_id);
    await assertAttendanceEditable(c, d.user_id, d.work_date);
    const [cur] = await c.execute('SELECT id, approved_at FROM attendance WHERE user_id = ? AND work_date = ? FOR UPDATE', [d.user_id, d.work_date]);
    if (cur[0]?.approved_at && !canManage(scope, a, d.user_id)) throw new Error('attendance-approved');
    if (cur[0]) await c.execute('UPDATE attendance SET status = ?, check_in = ?, check_out = ?, notes = ?, marked_by = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [d.status, d.check_in, d.check_out, d.notes, a.id, cur[0].id]);
    else await c.execute('INSERT INTO attendance (id,user_id,work_date,status,check_in,check_out,notes,marked_by) VALUES (?,?,?,?,?,?,?,?)', [randomUUID(), d.user_id, d.work_date, d.status, d.check_in, d.check_out, d.notes, a.id]);
    return { ok: true };
  });
}
export async function deleteAttendance(pool, token, input) {
  const { id } = z.object({ id: uuid }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    const [rows] = await c.execute('SELECT user_id,work_date FROM attendance WHERE id = ? FOR UPDATE', [id]);
    if (!rows[0]) throw new Error('record-not-found');
    if (!isSuper(a) && !canManage(await teamScope(c, a), a, rows[0].user_id)) throw new Error('permission-denied');
    await assertAttendanceEditable(c, rows[0].user_id, day(rows[0].work_date));
    await c.execute('DELETE FROM attendance WHERE id = ?', [id]);
    return { ok: true };
  });
}
export async function punch(pool, token, input) {
  const { kind } = z.object({ kind: z.enum(['in', 'out']) }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    const { today, time: now } = indiaNow();
    await lockPerson(c, a.id);
    await assertAttendanceEditable(c, a.id, today);
    const [cur] = await c.execute('SELECT id, check_in, approved_at FROM attendance WHERE user_id = ? AND work_date = ? FOR UPDATE', [a.id, today]);
    if (cur[0]?.approved_at) throw new Error('attendance-approved');
    if (kind === 'in') {
      if (cur[0]?.check_in) throw new Error('already-checked-in');
      if (cur[0]) await c.execute("UPDATE attendance SET check_in = ?, status = 'present', marked_by = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?", [now, a.id, cur[0].id]);
      else await c.execute("INSERT INTO attendance (id,user_id,work_date,status,check_in,marked_by) VALUES (?,?,?,'present',?,?)", [randomUUID(), a.id, today, now, a.id]);
    } else {
      if (!cur[0]?.check_in) throw new Error('check-in-first');
      if (cur[0].approved_at) throw new Error('attendance-approved');
      await c.execute('UPDATE attendance SET check_out = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [now, cur[0].id]);
    }
    return { ok: true };
  });
}
export async function approveAttendanceMonth(pool, token, input) {
  const d = z.object({ userId: uuid, month }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!canManage(await teamScope(c, a), a, d.userId)) throw new Error('permission-denied');
    await assertOpenPeriod(c, d.userId, d.month);
    const [r] = await c.execute('UPDATE attendance SET approved_at = UTC_TIMESTAMP(6), approved_by = ?, updated_at = UTC_TIMESTAMP(6) WHERE user_id = ? AND work_date >= ? AND work_date < ? AND approved_at IS NULL', [a.id, d.userId, d.month, monthEnd(d.month)]);
    return { approved: r.affectedRows };
  });
}
export async function attendancePaidDays(pool, token, input) {
  const d = z.object({ userId: uuid, month }).strict().parse(input);
  const a = await staff(pool, token);
  if (d.userId !== a.id && !canManage(await teamScope(pool, a), a, d.userId)) throw new Error('permission-denied');
  const [rows] = await pool.execute("SELECT COALESCE(SUM(CASE status WHEN 'present' THEN 1 WHEN 'work_from_home' THEN 1 WHEN 'half_day' THEN 0.5 ELSE 0 END),0) n FROM attendance WHERE user_id = ? AND approved_at IS NOT NULL AND work_date >= ? AND work_date < ?", [d.userId, d.month, monthEnd(d.month)]);
  return { days: Number(rows[0].n) };
}

// ---------- Leave ----------
const leaveShape = (r) => ({ id: r.id, user_id: r.user_id, leave_type: r.leave_type, start_date: day(r.start_date), end_date: day(r.end_date), reason: r.reason, status: r.status, decided_by: r.decided_by, decision_note: r.decision_note, created_at: iso(r.created_at) });
export async function listLeaves(pool, token) {
  const a = await staff(pool, token);
  const f = await visibleFilter(pool, a, 'user_id');
  const [rows] = await pool.execute(`SELECT id,user_id,leave_type,start_date,end_date,reason,status,decided_by,decision_note,created_at FROM leave_requests WHERE ${f.sql} ORDER BY created_at DESC LIMIT 2000`, f.params);
  return rows.map(leaveShape);
}
export async function applyLeave(pool, token, input) {
  const d = z.object({ leave_type: z.enum(['casual', 'sick', 'earned', 'unpaid', 'comp_off']), start_date: date, end_date: date, reason: optText(2000) }).strict().parse(input);
  if (d.end_date < d.start_date || !Number.isFinite(Date.parse(d.end_date) - Date.parse(d.start_date)) || Date.parse(d.end_date) - Date.parse(d.start_date) >= 800 * 86400000) throw new Error('end-before-start');
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    await lockPerson(c, a.id);
    await assertOpenPeriod(c, a.id, d.start_date, d.end_date);
    const [overlap] = await c.execute("SELECT id FROM leave_requests WHERE user_id=? AND status IN ('pending','approved') AND start_date<=? AND end_date>=? LIMIT 1 FOR UPDATE", [a.id, d.end_date, d.start_date]);
    if (overlap.length) throw new Error('leave-overlap');
    await assertLeaveBalance(c, a.id, d);
    const id = randomUUID();
    await c.execute("INSERT INTO leave_requests (id,user_id,leave_type,start_date,end_date,reason,status) VALUES (?,?,?,?,?,?,'pending')", [id, a.id, d.leave_type, d.start_date, d.end_date, d.reason]);
    const [me] = await c.execute('SELECT manager_id FROM profiles WHERE id = ?', [a.id]);
    await notifyUsers(c, [me[0]?.manager_id, ...await usersWithRoles(c, ['super_admin', 'hr_head'])].filter((x) => x !== a.id), 'New leave request', `${a.fullName ?? 'An employee'} applied for ${d.leave_type} leave from ${d.start_date} to ${d.end_date}.${d.reason ? ` Reason: ${d.reason}` : ''}`, '/my-team');
    return { id };
  });
}
export async function decideLeave(pool, token, input) {
  const d = z.object({ id: uuid, status: z.enum(['approved', 'rejected']), note: optText(2000) }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    const [rows] = await c.execute('SELECT user_id, status, start_date, end_date, leave_type FROM leave_requests WHERE id = ? FOR UPDATE', [d.id]);
    const l = rows[0];
    if (!l) throw new Error('record-not-found');
    if (l.user_id === a.id || !canManage(await teamScope(c, a), a, l.user_id)) throw new Error('permission-denied');
    if (d.status === 'approved' || l.status === 'approved') await assertOpenPeriod(c, l.user_id, day(l.start_date), day(l.end_date));
    await c.execute('UPDATE leave_requests SET status = ?, decision_note = ?, decided_by = ?, decided_at = UTC_TIMESTAMP(6), updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [d.status, d.note, a.id, d.id]);
    // Attendance follows the decision, so payroll and the attendance sheet never disagree with approved leave.
    await syncLeaveAttendance(c, l, a.id, d.status === 'approved');
    await notifyUsers(c, [l.user_id], `Leave request ${d.status}`, `Your leave from ${day(l.start_date)} to ${day(l.end_date)} was ${d.status}.${d.note ? ` Note: ${d.note}` : ''}`, '/my-hr');
    return { ok: true };
  });
}
export async function cancelLeave(pool, token, input) {
  const { id } = z.object({ id: uuid }).strict().parse(input);
  const a = await staff(pool, token);
  const [r] = await pool.execute("DELETE FROM leave_requests WHERE id = ? AND user_id = ? AND status = 'pending'", [id, a.id]);
  if (!r.affectedRows) throw new Error('leave-not-pending');
  return { ok: true };
}

// ---------- Reviews & salary ----------
export async function listReviews(pool, token, input) {
  const { month: m } = z.object({ month }).strict().parse(input);
  const a = await staff(pool, token);
  const f = await visibleFilter(pool, a, 'user_id');
  const [rows] = await pool.execute(`SELECT id,user_id,period_month,rating,goals_met,strengths,improvements,comments,reviewer_id FROM performance_reviews WHERE period_month = ? AND ${f.sql}`, [m, ...f.params]);
  return rows.map((r) => ({ id: r.id, user_id: r.user_id, period_month: day(r.period_month), rating: num(r.rating), goals_met: num(r.goals_met), strengths: r.strengths, improvements: r.improvements, comments: r.comments, reviewer_id: r.reviewer_id }));
}
export async function saveReview(pool, token, input) {
  const d = z.object({ user_id: uuid, period_month: month, rating: z.number().min(0).max(10), goals_met: z.number().min(0).max(100).nullable().default(null), strengths: optText(4000), improvements: optText(4000), comments: optText(4000) }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (d.user_id === a.id || !canManage(await teamScope(c, a), a, d.user_id)) throw new Error('permission-denied');
    await lockPerson(c, d.user_id);
    const [found] = await c.execute('SELECT id FROM performance_reviews WHERE user_id = ? AND period_month = ?', [d.user_id, d.period_month]);
    const vals = [d.rating, d.goals_met, d.strengths, d.improvements, d.comments, a.id];
    if (found[0]) await c.execute('UPDATE performance_reviews SET rating=?,goals_met=?,strengths=?,improvements=?,comments=?,reviewer_id=?,updated_at=UTC_TIMESTAMP(6) WHERE id = ?', [...vals, found[0].id]);
    else await c.execute('INSERT INTO performance_reviews (rating,goals_met,strengths,improvements,comments,reviewer_id,id,user_id,period_month) VALUES (?,?,?,?,?,?,?,?,?)', [...vals, randomUUID(), d.user_id, d.period_month]);
    await notifyUsers(c, [d.user_id], `Performance review updated — ${d.period_month.slice(0, 7)}`, 'Your performance review has been updated in the CRM.', '/my-hr');
    return { ok: true };
  });
}
const slipShape = (r) => ({ id: r.id, user_id: r.user_id, period_month: day(r.period_month), basic: num(r.basic), hra: num(r.hra), allowances: num(r.allowances), deductions: num(r.deductions), days_paid: num(r.days_paid), status: r.status, notes: r.notes, shared_with_employee: Boolean(r.shared), details: r.details_json ? salaryDetailsSchema.parse(JSON.parse(r.details_json)) : null });
export async function listSalarySlips(pool, token, input) {
  const { month: m } = z.object({ month }).strict().parse(input);
  const a = await staff(pool, token);
  // Salary is confidential: HR and the Super Admin see every slip; everyone else, a team head included, sees only
  // their own slip, and only after HR shares it.
  const own = isHr(a) ? { sql: '1=1', params: [] } : { sql: 's.user_id = ? AND v.record_id IS NOT NULL', params: [a.id] };
  const [rows] = await pool.execute(`SELECT s.id,s.user_id,s.period_month,s.basic,s.hra,s.allowances,s.deductions,s.days_paid,s.status,s.notes,d.details_json,v.record_id AS shared FROM salary_slips s LEFT JOIN hostinger_salary_details d ON d.slip_id=s.id LEFT JOIN hostinger_hr_shares v ON v.kind='salary' AND v.record_id=s.id WHERE s.period_month = ? AND ${own.sql}`, [m, ...own.params]);
  return rows.map(slipShape);
}
export async function saveSalarySlip(pool, token, input) {
  const d = z.object({ user_id: uuid, period_month: month, basic: money.default(0), hra: money.default(0), allowances: money.default(0), deductions: money.default(0), days_paid: z.number().min(0).max(31).default(0), status: z.enum(['draft', 'finalised', 'paid']).default('draft'), notes: optText(2000), details: salaryDetailsSchema.nullable().optional() }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!isHr(a)) throw new Error('permission-denied');
    await lockPerson(c, d.user_id);
    const [found] = await c.execute('SELECT id,status FROM salary_slips WHERE user_id = ? AND period_month = ? FOR UPDATE', [d.user_id, d.period_month]);
    // Closing a slip, or changing one that is closed, is the HR Head's or Super Admin's review.
    if ((d.status !== 'draft' || (found[0] && found[0].status !== 'draft')) && !isHrHead(a)) throw new Error('payroll-review-required');
    const totals = d.details ? salaryTotals(d.details) : d;
    if (found[0] && found[0].status !== 'draft' && d.status === 'draft') {
      await c.execute("UPDATE salary_slips SET status='draft',updated_at=UTC_TIMESTAMP(6) WHERE id=?", [found[0].id]);
      await c.execute("DELETE FROM hostinger_hr_shares WHERE kind='salary' AND record_id=?", [found[0].id]);
      await c.execute("INSERT INTO audit_logs (id,actor_id,entity_type,entity_id,action,field_name,old_value,new_value) VALUES (?,?,'salary_slip',?,'update','status',?,'draft')", [randomUUID(),a.id,found[0].id,found[0].status]);
      return { ok: true };
    }
    if (found[0] && found[0].status !== 'draft') {
      if (found[0].status !== 'finalised' || d.status !== 'paid') throw new Error('payroll-closed');
      await c.execute("UPDATE salary_slips SET status='paid',updated_at=UTC_TIMESTAMP(6) WHERE id=?", [found[0].id]);
      return { ok: true };
    }
    if (Math.round(totals.deductions * 100) > Math.round((totals.basic + totals.hra + totals.allowances) * 100)) throw new Error('salary-invalid-total');
    const vals = [totals.basic, totals.hra, totals.allowances, totals.deductions, d.days_paid, d.status, d.notes];
    const slipId = found[0]?.id ?? randomUUID();
    if (found[0]) await c.execute('UPDATE salary_slips SET basic=?,hra=?,allowances=?,deductions=?,days_paid=?,status=?,notes=?,updated_at=UTC_TIMESTAMP(6) WHERE id = ?', [...vals, found[0].id]);
    else await c.execute('INSERT INTO salary_slips (basic,hra,allowances,deductions,days_paid,status,notes,id,user_id,period_month,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [...vals, slipId, d.user_id, d.period_month, a.id]);
    if (d.details) {
      const [people] = await c.execute('SELECT employee_code,full_name,email FROM profiles WHERE id = ?', [d.user_id]);
      const person = people[0];
      if (!person) throw new Error('employee-not-found');
      const details = { ...d.details, employee_code: person.employee_code ?? '', employee_name: person.full_name || person.email };
      await c.execute('INSERT INTO hostinger_salary_details (slip_id,details_json) VALUES (?,?) ON DUPLICATE KEY UPDATE details_json=VALUES(details_json)', [slipId, JSON.stringify(details)]);
    } else await c.execute('DELETE FROM hostinger_salary_details WHERE slip_id = ?', [slipId]);
    return { ok: true };
  });
}
export async function deleteSalarySlip(pool, token, input) {
  const { id } = z.object({ id: uuid }).strict().parse(input);
  const a = await staff(pool, token);
  if (!isHr(a)) throw new Error('permission-denied');
  await withTransaction(pool, async c => {
    const [slips] = await c.execute('SELECT status FROM salary_slips WHERE id=? FOR UPDATE', [id]);
    if (!slips.length) throw new Error('record-not-found');
    if (slips[0].status !== 'draft') throw new Error('payroll-closed');
    await c.execute('DELETE FROM hostinger_salary_details WHERE slip_id = ?', [id]);
    await c.execute("DELETE FROM hostinger_hr_shares WHERE kind='salary' AND record_id = ?", [id]);
    await c.execute('DELETE FROM salary_slips WHERE id = ?', [id]);
  });
  return { ok: true };
}

// ---------- Offers, holidays, work logs ----------
const offerFields = z.object({ candidate_name: text(300).min(1), candidate_email: z.string().trim().email().max(191).nullable().default(null).or(z.literal('').transform(() => null)), candidate_phone: optText(30), designation_title: optText(200), department_id: uuid.nullable().default(null), annual_ctc: money, joining_date: date.nullable().default(null), status: z.enum(['draft', 'sent', 'accepted', 'rejected']).default('draft'), body: optText(20000) });
const offerShape = (r) => ({ id: r.id, candidate_name: r.candidate_name, candidate_email: r.candidate_email, candidate_phone: r.candidate_phone, designation_title: r.designation_title, department_id: r.department_id, annual_ctc: num(r.annual_ctc), joining_date: day(r.joining_date), status: r.status, body: r.body, created_at: iso(r.created_at), shared_with_employee: Boolean(r.shared) });
const offerManager = (a) => isHr(a) || has(a, 'sales_head');
export async function listOffers(pool, token) {
  const a = await staff(pool, token);
  const [rows] = offerManager(a)
    ? await pool.execute("SELECT o.*, v.record_id AS shared FROM offer_letters o LEFT JOIN hostinger_hr_shares v ON v.kind='offer' AND v.record_id=o.id ORDER BY o.created_at DESC LIMIT 1000")
    : await pool.execute("SELECT o.*, v.record_id AS shared FROM offer_letters o LEFT JOIN hostinger_hr_shares v ON v.kind='offer' AND v.record_id=o.id WHERE o.created_by = ? ORDER BY o.created_at DESC LIMIT 1000", [a.id]);
  return rows.map(offerShape);
}
export async function saveOffer(pool, token, input) {
  const raw = z.object({ id: uuid.optional() }).passthrough().parse(input);
  const { id: _ignored, created_at: _c, ...fields } = raw;
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!offerManager(a)) throw new Error('permission-denied');
    if (raw.id) {
      const changes = offerFields.partial().strict().parse(fields);
      const keys = Object.keys(changes);
      if (keys.length) {
        const [r] = await c.execute(`UPDATE offer_letters SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = UTC_TIMESTAMP(6) WHERE id = ?`, [...keys.map((k) => changes[k]), raw.id]);
        if (!r.affectedRows) throw new Error('record-not-found');
      }
      return { id: raw.id };
    }
    const d = offerFields.strict().parse(fields), id = randomUUID();
    await c.execute('INSERT INTO offer_letters (id,candidate_name,candidate_email,candidate_phone,designation_title,department_id,annual_ctc,joining_date,status,body,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [id, d.candidate_name, d.candidate_email, d.candidate_phone, d.designation_title, d.department_id, d.annual_ctc, d.joining_date, d.status, d.body, a.id]);
    return { id };
  });
}
export async function deleteOffer(pool, token, input) {
  const { id } = z.object({ id: uuid }).strict().parse(input);
  const a = await staff(pool, token);
  if (!offerManager(a)) throw new Error('permission-denied');
  await withTransaction(pool, async (c) => {
    await c.execute("DELETE FROM hostinger_hr_shares WHERE kind='offer' AND record_id = ?", [id]);
    await c.execute('DELETE FROM offer_letters WHERE id = ?', [id]);
  });
  return { ok: true };
}
/** Offer letters HR shared with the signed-in employee, matched by the employee's login email. */
export async function listMyOffers(pool, token) {
  const a = await staff(pool, token);
  const [rows] = await pool.execute("SELECT o.*, v.record_id AS shared FROM offer_letters o JOIN hostinger_hr_shares v ON v.kind='offer' AND v.record_id=o.id JOIN profiles p ON p.id = ? AND p.email IS NOT NULL AND LOWER(p.email) = LOWER(o.candidate_email) ORDER BY o.created_at DESC LIMIT 100", [a.id]);
  return rows.map(offerShape);
}
/** HR decides when a salary slip or offer letter becomes visible in the employee's My HR. */
export async function setHrShare(pool, token, input) {
  const d = z.object({ kind: z.enum(['salary', 'offer']), id: uuid, shared: z.boolean() }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!(d.kind === 'salary' ? isHr(a) : offerManager(a))) throw new Error('permission-denied');
    let recipient = null, title = '';
    if (d.kind === 'salary') {
      const [rows] = await c.execute('SELECT user_id, period_month FROM salary_slips WHERE id = ? FOR UPDATE', [d.id]);
      if (!rows[0]) throw new Error('record-not-found');
      recipient = rows[0].user_id; title = `Salary slip available — ${day(rows[0].period_month).slice(0, 7)}`;
    } else {
      const [rows] = await c.execute('SELECT o.id, p.id AS user_id FROM offer_letters o LEFT JOIN profiles p ON p.email IS NOT NULL AND LOWER(p.email) = LOWER(o.candidate_email) WHERE o.id = ? FOR UPDATE', [d.id]);
      if (!rows[0]) throw new Error('record-not-found');
      recipient = rows[0].user_id ?? null; title = 'Your offer letter is available';
    }
    if (!d.shared) { await c.execute('DELETE FROM hostinger_hr_shares WHERE kind = ? AND record_id = ?', [d.kind, d.id]); return { ok: true, shared: false }; }
    const [r] = await c.execute('INSERT IGNORE INTO hostinger_hr_shares (kind, record_id, shared_by) VALUES (?,?,?)', [d.kind, d.id, a.id]);
    if (r.affectedRows && recipient) await notifyUsers(c, [recipient], title, 'Open My HR in the CRM to view and download it.', '/my-hr');
    return { ok: true, shared: true, employeeFound: Boolean(recipient) };
  });
}
/** Uses stored candidate details and a snapshot of saved terms, never a browser-provided recipient. */
export async function sendOfferEmail(pool, token, input, configured) {
  const { id } = z.object({ id: uuid }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!isHr(a)) throw new Error('permission-denied');
    if (!configured) throw new Error('offer-email-unconfigured');
    const [rows] = await c.execute('SELECT candidate_name,candidate_email,body FROM offer_letters WHERE id = ? FOR UPDATE', [id]);
    const offer = rows[0];
    if (!offer) throw new Error('record-not-found');
    const email = z.string().trim().email().max(191).safeParse(offer.candidate_email);
    if (!email.success) throw new Error('offer-email-missing');
    if (!offer.body?.trim()) throw new Error('offer-body-missing');
    const payload = JSON.stringify({ candidateName: offer.candidate_name, letterBody: offer.body });
    const revision = createHash('sha256').update(email.data).update(payload).digest('hex');
    const eventKey = `offer-letter:${id}:${revision}`;
    await queueLeadEmail(c, eventKey, email.data, 'Your offer letter - Interior Home Expert', payload);
    const [jobs] = await c.execute('SELECT status FROM hostinger_lead_email_jobs WHERE event_key = ?', [eventKey]);
    const status = jobs[0]?.status ?? 'pending';
    if (status === 'failed') throw new Error('offer-email-failed');
    return { queued: status !== 'sent', alreadySent: status === 'sent' };
  });
}

export { staff, teamScope } from './hr-shared.mjs';
export * from './hr-payroll.mjs';
export * from './hr-extras.mjs';
