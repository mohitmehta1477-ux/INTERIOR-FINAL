import { randomUUID } from 'node:crypto';
import { withTransaction } from './transaction.mjs';
import { requireActor, constructionHead } from './execution-access.mjs';

export function assertDateRange(start, end) {
  for (const value of [start, end]) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(`${value}T00:00:00Z`)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value) throw new Error('valid-date-required');
  }
  if (start > end) throw new Error('end-before-start');
}
export function assertEngineerActor(actor, project, engineer) {
  if (!project.parent_project_id || project.owner_id !== actor.id || !engineer || !engineer.is_active || engineer.department_id !== project.department_id || String(engineer.title).trim().toLowerCase() !== 'site engineer' || actor.roles.some((r) => ['sales_head', 'sales_executive', 'team_head'].includes(r))) throw new Error('assigned-site-engineer-required');
  if (project.end_date) throw new Error('execution-dates-locked');
}
export async function assignSiteEngineer(pool, token, projectId, engineerId) {
  const actor = await requireActor(pool, token);
  return withTransaction(pool, async (connection) => {
    const [projects] = await connection.execute('SELECT id,owner_id,department_id,parent_project_id,status FROM projects WHERE id = ? FOR UPDATE', [projectId]);
    const project = projects[0];
    if (!project || !await constructionHead(connection, actor.id, projectId)) throw new Error('construction-head-required');
    if (['closed', 'completed', 'cancelled'].includes(project.status)) throw new Error('project-not-active');
    const [engineers] = await connection.execute("SELECT pr.id FROM profiles pr LEFT JOIN designations dg ON dg.id = pr.designation_id WHERE pr.id = ? AND pr.is_active = 1 AND pr.department_id = ? AND LOWER(TRIM(COALESCE(dg.title,pr.designation,''))) = 'site engineer' FOR UPDATE", [engineerId, project.department_id]);
    if (!engineers[0]) throw new Error('active-construction-engineer-required');
    await connection.execute('UPDATE projects SET owner_id = ?,awaiting_construction_head = 0,updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [engineerId, projectId]);
    await connection.execute('INSERT INTO project_assignments (id,project_id,from_department_id,from_owner_id,to_department_id,to_owner_id,actor_id,note) VALUES (?,?,?,?,?,?,?,?)', [randomUUID(), projectId, project.department_id, project.owner_id, project.department_id, engineerId, actor.id, 'Construction Head assigned Site Engineer']);
    await connection.execute('INSERT INTO notifications (id,user_id,title,body,link,is_read) VALUES (?,?,?,?,?,0)', [randomUUID(), engineerId, 'Execution project assigned', 'Enter the project dates.', `/projects/${projectId}`]);
    return { projectId, engineerId };
  });
}
export async function setExecutionDates(pool, token, projectId, start, end) {
  assertDateRange(start, end);
  const actor = await requireActor(pool, token);
  return withTransaction(pool, async (connection) => {
    const [projects] = await connection.execute('SELECT id,parent_project_id,department_id,owner_id,start_date,end_date,status FROM projects WHERE id = ? FOR UPDATE', [projectId]);
    const project = projects[0];
    if (!project || ['closed', 'completed', 'cancelled'].includes(project.status)) throw new Error('project-not-active');
    const [engineers] = await connection.execute("SELECT pr.department_id,pr.is_active,COALESCE(dg.title,pr.designation,'') AS title FROM profiles pr LEFT JOIN designations dg ON dg.id = pr.designation_id WHERE pr.id = ?", [actor.id]);
    assertEngineerActor(actor, project, engineers[0]);
    await connection.execute('UPDATE projects SET start_date = ?,end_date = ?,updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [start, end, projectId]);
    await connection.execute('INSERT INTO project_updates (id,project_id,event_type,title,actor_id,is_internal,email_sent) VALUES (?,?,?,?,?,0,0)', [randomUUID(), projectId, 'dates_set', 'Execution dates saved and locked', actor.id]);
    return { projectId, start, end };
  });
}