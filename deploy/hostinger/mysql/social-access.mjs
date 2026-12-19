/** Node-only: who a person is inside the Social Media team. Everything is read from HRMS records by ID:
 * the linked department, its appointed Head, designation reporting lines and each person's reporting head.
 * Names and job titles are never matched. The side menu (`me`) and every social action use this one check. */
import { isSocialManager, isSocialMember, linkedDepartmentId, reportingChain } from './social-rules.mjs';

export const SOCIAL_TEAM_SETTING = 'social_department';

/** The HRMS department linked by "Set up Social Media team", or null while none is linked (or it was deleted). */
export async function socialDepartment(c, lock = false) {
  const [settings] = await c.execute(`SELECT value FROM app_settings WHERE \`key\` = ?${lock ? ' FOR UPDATE' : ''}`, [SOCIAL_TEAM_SETTING]);
  const id = linkedDepartmentId(settings[0]?.value);
  if (!id) return null;
  const [rows] = await c.execute(`SELECT id,name,head_id FROM departments WHERE id = ?${lock ? ' FOR UPDATE' : ''}`, [id]);
  return rows[0] ?? null;
}

export async function linkSocialDepartment(c, departmentId) {
  await c.execute('INSERT INTO app_settings (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = UTC_TIMESTAMP(6)', [SOCIAL_TEAM_SETTING, JSON.stringify({ id: departmentId })]);
}

/** member: onboarded into the linked department. head: appointed Head of it (or Super Admin). manager: Head, or a
 * designation that other designations report to. reports: null = the whole department (Head, Super Admin),
 * otherwise the IDs of the people below this person in the HRMS reporting line (empty for an employee). */
export async function socialAccess(c, actor) {
  const superAdmin = actor.roles.includes('super_admin');
  const department = await socialDepartment(c);
  const [rows] = department ? await c.execute('SELECT department_id,designation_id,is_active FROM profiles WHERE id = ?', [actor.id]) : [[]];
  const p = rows[0];
  const member = isSocialMember({ roles: actor.roles, active: p?.is_active, departmentId: p?.department_id, socialDepartmentId: department?.id });
  const head = superAdmin || (member && Boolean(department.head_id) && department.head_id === actor.id);
  let leadsDesignations = false;
  if (member && !head && p.designation_id) {
    const [below] = await c.execute('SELECT 1 FROM designations WHERE reports_to_designation_id = ? LIMIT 1', [p.designation_id]);
    leadsDesignations = below.length > 0;
  }
  const manager = isSocialManager({ superAdmin, head, leadsDesignations });
  let reports = null;
  if (!head) {
    reports = new Set();
    if (manager) {
      const [people] = await c.execute('SELECT id,manager_id FROM profiles WHERE department_id = ?', [department.id]);
      reports = reportingChain(people, actor.id);
    }
  }
  return { superAdmin, member, departmentId: department?.id ?? null, head, manager, reports };
}
