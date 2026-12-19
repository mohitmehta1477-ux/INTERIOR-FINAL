import { salesPosition, validSalesParent } from '../../../src/lib/crm/sales-position.mjs';

const salesPeopleSql = `SELECT p.id, p.manager_id, p.manager_locked, p.is_active,
  COALESCE(d.title, p.designation) title, d.is_head,
  EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=p.id AND r.role='sales_head') head_role
  FROM profiles p LEFT JOIN designations d ON d.id=p.designation_id
  WHERE p.department_id=? ORDER BY p.created_at, p.id`;
const rank = (p, headId) => salesPosition({ title: p.title, is_head: Boolean(p.is_head) || p.id === headId, default_role: p.head_role ? 'sales_head' : null });

/** Preserve valid assignments; leave unconfigured/ambiguous manager placement waiting. */
export async function syncSalesReporting(c, departmentId) {
  if (!departmentId) return;
  const [departments] = await c.execute('SELECT name, head_id FROM departments WHERE id=? FOR UPDATE', [departmentId]);
  const department = departments[0];
  if (String(department?.name ?? '').trim().toLowerCase() !== 'sales') return;
  const [people] = await c.execute(`${salesPeopleSql} FOR UPDATE`, [departmentId]);
  for (const p of people.filter((person) => person.is_active)) {
    const child = rank(p, department.head_id);
    const existing = people.find((m) => m.id === p.manager_id && m.is_active);
    const valid = existing && validSalesParent(child, rank(existing, department.head_id));
    const candidates = people.filter((m) => m.is_active && m.id !== p.id && validSalesParent(child, rank(m, department.head_id)));
    const managerId = child === 'head' ? null : valid ? existing.id : candidates.length === 1 ? candidates[0].id : null;
    await c.execute('UPDATE profiles SET manager_id=?, manager_locked=?, updated_at=UTC_TIMESTAMP(6) WHERE id=?', [managerId, valid && p.manager_locked ? 1 : 0, p.id]);
  }
}

/** Shared guard for manual manager changes on both staff-edit and My Team paths. */
export async function assertSalesReporting(c, userId, managerId, departmentId) {
  const [targets] = await c.execute('SELECT department_id FROM profiles WHERE id=?', [userId]);
  const deptId = departmentId === undefined ? targets[0]?.department_id : departmentId;
  if (!deptId) return;
  const [departments] = await c.execute('SELECT name, head_id FROM departments WHERE id=?', [deptId]);
  const dept = departments[0];
  if (String(dept?.name ?? '').trim().toLowerCase() !== 'sales') return;
  const [people] = await c.execute(salesPeopleSql, [deptId]);
  const target = people.find((p) => p.id === userId);
  if (!target) throw new Error('reassign-out-of-scope');
  const child = rank(target, dept.head_id);
  if (!managerId) {
    if (child !== 'head') throw new Error('reassign-out-of-scope');
    return;
  }
  const parent = people.find((p) => p.id === managerId && p.is_active && p.id !== userId);
  if (!parent || !validSalesParent(child, rank(parent, dept.head_id))) throw new Error('reassign-out-of-scope');
}