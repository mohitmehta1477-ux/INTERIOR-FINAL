import { randomUUID } from 'node:crypto';
import type mysql from 'mysql2/promise';

/** Positions as [title, reports to]; a position reports to one listed before it. */
export type Positions = readonly (readonly [string, string | null])[];
export const STANDARD_POSITIONS: Positions = [
  ['Social Media Head', null], ['Social Media Manager', 'Social Media Head'], ['Video Editor', 'Social Media Manager'],
  ['Graphic Designer', 'Social Media Manager'], ['Videographer', 'Social Media Manager'],
];

/** Test set-up: links the module to this HRMS department by ID, creates its positions with their reporting lines
 * and gives every person of the department the position their profile names. */
export async function linkSocialHrms(pool: mysql.Pool, departmentId: string, positions: Positions = STANDARD_POSITIONS) {
  await pool.execute("INSERT INTO app_settings (`key`, value) VALUES ('social_department', ?)", [JSON.stringify({ id: departmentId })]);
  const ids = new Map<string, string>();
  for (const [title, reportsTo] of positions) {
    const id = randomUUID();
    ids.set(title, id);
    await pool.execute('INSERT INTO designations (id,title,department_id,is_head,reports_to_designation_id,default_role) VALUES (?,?,?,?,?,?)', [id, title, departmentId, reportsTo ? 0 : 1, reportsTo ? ids.get(reportsTo) ?? null : null, reportsTo ? 'team_member' : 'team_head']);
  }
  await pool.execute('UPDATE profiles p JOIN designations d ON d.title = p.designation AND d.department_id = p.department_id SET p.designation_id = d.id WHERE p.department_id = ?', [departmentId]);
}
