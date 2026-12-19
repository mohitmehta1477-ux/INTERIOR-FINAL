/** Node-only. Construction Head picks a Site Engineer for an execution project. */
import { z } from 'zod';
import { actorFor } from './projects.mjs';
import { constructionHead } from './execution-access.mjs';
import { assignSiteEngineer } from './execution-dates.mjs';

const uuid = z.string().uuid();
export async function siteEngineerOptions(pool, token, input) {
  const { projectId } = z.object({ projectId: uuid }).strict().parse(input);
  const actor = await actorFor(pool, token);
  if (!await constructionHead(pool, actor.id, projectId)) return { canAssign: false, engineers: [] };
  // Same eligibility rule as the assignment guard; professional details only.
  const [rows] = await pool.execute("SELECT pr.id,pr.full_name FROM projects p JOIN profiles pr ON pr.department_id = p.department_id AND pr.is_active = 1 LEFT JOIN designations dg ON dg.id = pr.designation_id WHERE p.id = ? AND LOWER(TRIM(COALESCE(dg.title,pr.designation,''))) = 'site engineer' ORDER BY pr.full_name", [projectId]);
  return { canAssign: true, engineers: rows.map((r) => ({ id: r.id, full_name: r.full_name ?? null })) };
}
export async function assignEngineer(pool, token, input) {
  const d = z.object({ projectId: uuid, engineerId: uuid }).strict().parse(input);
  return assignSiteEngineer(pool, token, d.projectId, d.engineerId);
}
