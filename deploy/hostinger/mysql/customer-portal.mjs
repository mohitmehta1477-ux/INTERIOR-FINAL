/** Node-only customer portal. Ownership is checked in SQL, never inferred from email/browser state. */
import { z } from 'zod';
import { resolveSession } from './auth.mjs';

const uuid = z.string().uuid();
const iso = (v) => v ? new Date(v).toISOString() : null;
const day = (v) => v ? (v instanceof Date ? v.toISOString().slice(0,10) : String(v).slice(0,10)) : null;
async function customer(c, token) {
  const a = await resolveSession(c,token);
  if (!a) throw new Error('not-signed-in');
  if (a.roles.length !== 1 || a.roles[0] !== 'customer') throw new Error('permission-denied');
  return a;
}
async function owned(c,a,id) {
  const [rows] = await c.execute('SELECT id,name,status,lead_id,quotation_id,parent_project_id,start_date,end_date,total_amount,advance_paid FROM projects WHERE id=? AND customer_user_id=?', [id,a.id]);
  if (!rows[0]) throw new Error('project-not-found');
  return rows[0];
}
const projectShape = (p) => ({ id:p.id,name:p.name,status:p.status,kind:p.parent_project_id ? 'execution':'design',startDate:day(p.start_date),endDate:day(p.end_date),total:String(p.total_amount),advance:String(p.advance_paid) });
async function permittedProjects(c,a,p) {
  const ids = [p.id];
  if (p.parent_project_id) {
    const [parent] = await c.execute('SELECT id FROM projects WHERE id=? AND customer_user_id=? AND lead_id=?', [p.parent_project_id,a.id,p.lead_id]);
    if (parent[0]) ids.push(parent[0].id);
  }
  return ids;
}
export async function listCustomerProjects(pool,token) {
  const a = await customer(pool,token);
  const [rows] = await pool.execute('SELECT id,name,status,parent_project_id,start_date,end_date,total_amount,advance_paid FROM projects WHERE customer_user_id=? ORDER BY created_at DESC,id', [a.id]);
  return { projects:rows.map(projectShape) };
}
export async function readCustomerProject(pool,token,input) {
  const { projectId } = z.object({ projectId:uuid }).strict().parse(input);
  const a = await customer(pool,token), p = await owned(pool,a,projectId);
  const ids = await permittedProjects(pool,a,p), marks = ids.map(() => '?').join(',');
  const [directTeam] = await pool.execute(`SELECT DISTINCT pr.id,pr.full_name,pr.phone,COALESCE(NULLIF(des.title,''),NULLIF(pr.designation,'')) designation FROM profiles pr LEFT JOIN designations des ON des.id=pr.designation_id WHERE pr.is_active=1 AND (EXISTS(SELECT 1 FROM project_members m WHERE m.user_id=pr.id AND m.project_id IN (${marks})) OR EXISTS(SELECT 1 FROM projects t LEFT JOIN departments d ON d.id=t.department_id WHERE t.id IN (${marks}) AND (t.owner_id=pr.id OR d.head_id=pr.id)) OR EXISTS(SELECT 1 FROM project_handovers h WHERE h.requested_by=pr.id AND h.project_id IN (${marks})) OR EXISTS(SELECT 1 FROM projects t JOIN leads l ON l.id=t.lead_id WHERE t.id IN (${marks}) AND l.assigned_to=pr.id) OR EXISTS(SELECT 1 FROM project_tasks task WHERE task.project_id IN (${marks}) AND task.assigned_to=pr.id)) ORDER BY pr.full_name`, [...ids,...ids,...ids,...ids,...ids]);
  // Follow Executive -> Manager -> Head, using only saved relationships, never department-wide staff.
  const directIds = directTeam.map((r) => r.id);
  const heads = [];
  const seen = new Set(directIds);
  let reportingIds = directIds;
  for (let level = 0; level < 2 && reportingIds.length; level++) {
    const memberMarks = reportingIds.map(() => '?').join(',');
    const [reporting] = await pool.execute(`SELECT DISTINCT pr.id,pr.full_name,pr.phone,COALESCE(NULLIF(des.title,''),NULLIF(pr.designation,'')) designation FROM profiles pr LEFT JOIN designations des ON des.id=pr.designation_id WHERE pr.is_active=1 AND EXISTS(SELECT 1 FROM profiles staff LEFT JOIN departments d ON d.id=staff.department_id WHERE staff.id IN (${memberMarks}) AND (staff.manager_id=pr.id OR d.head_id=pr.id))`, reportingIds);
    const additional = reporting.filter((r) => !seen.has(r.id));
    heads.push(...additional);
    reportingIds = additional.map((r) => r.id);
    for (const id of reportingIds) seen.add(id);
  }
  const candidates = [...new Map([...directTeam,...heads].map((r) => [r.id,r])).values()];
  // Apply customer-only exclusions after every contact source and reporting level has been resolved.
  let hiddenIds = new Set();
  if (candidates.length) {
    const [hidden] = await pool.execute(`SELECT pr.id FROM profiles pr LEFT JOIN designations des ON des.id=pr.designation_id LEFT JOIN departments d ON d.id=COALESCE(pr.department_id,des.department_id) WHERE pr.id IN (${candidates.map(() => '?').join(',')}) AND (EXISTS(SELECT 1 FROM user_roles roles WHERE roles.user_id=pr.id AND roles.role='sales_head') OR LOWER(TRIM(COALESCE(NULLIF(des.title,''),pr.designation,''))) IN ('sales head','design head','designer head','designing head','head of design','head of sales') OR (LOWER(TRIM(d.name)) IN ('sales','design','designer','designing') AND (d.head_id=pr.id OR des.is_head=1 OR EXISTS(SELECT 1 FROM user_roles roles WHERE roles.user_id=pr.id AND roles.role='team_head'))))`, candidates.map((r) => r.id));
    hiddenIds = new Set(hidden.map((r) => r.id));
  }
  const team = candidates.filter((r) => !hiddenIds.has(r.id)).toSorted((a,b) => (a.full_name ?? '').localeCompare(b.full_name ?? ''));
  const [stages] = await pool.execute('SELECT id,stage,amount,status,due_date,paid_at FROM project_payments WHERE project_id=? ORDER BY created_at,id', [p.id]);
  const [quotes] = await pool.execute("SELECT id,quote_number,purpose,status,total_amount FROM quotations WHERE lead_id=? AND (project_id=? OR id=?) AND status IN ('sent','approved','paid') AND superseded_at IS NULL ORDER BY created_at DESC", [p.lead_id,p.id,p.quotation_id]);
  const [tasks] = await pool.execute('SELECT t.id,t.title,t.status,t.start_date,t.due_date,f.file_name FROM project_tasks t LEFT JOIN hostinger_task_files f ON f.task_id=t.id WHERE t.project_id=? ORDER BY t.sort_order,t.created_at', [p.id]);
  const [handovers] = await pool.execute(`SELECT h.id,h.kind,h.note,h.file_name,h.status,h.customer_note,h.created_at,f.handover_id available FROM project_handovers h LEFT JOIN hostinger_handover_files f ON f.handover_id=h.id WHERE h.project_id IN (${marks}) ORDER BY h.created_at DESC`,ids);
  const [updates] = await pool.execute('SELECT id,title,body,created_at FROM project_updates WHERE project_id=? AND is_internal=0 ORDER BY created_at DESC LIMIT 100', [p.id]);
  return {
    project:projectShape(p),
    team:team.map((r) => ({ id:r.id,name:r.full_name,phone:r.phone ?? null,designation:r.designation ?? null })),
    stages:stages.map((r) => ({ id:r.id,name:r.stage,amount:String(r.amount),status:r.status,dueDate:day(r.due_date),paidAt:iso(r.paid_at) })),
    quotations:quotes.map((r) => ({ id:r.id,number:r.quote_number,purpose:r.purpose,status:r.status,total:String(r.total_amount) })),
    tasks:tasks.map((r) => ({ id:r.id,title:r.title,status:r.status,startDate:day(r.start_date),dueDate:day(r.due_date),fileName:r.file_name ?? null })),
    handovers:handovers.map((r) => ({ id:r.id,kind:r.kind,note:r.note,fileName:r.file_name,status:r.status,customerNote:r.customer_note,createdAt:iso(r.created_at),available:Boolean(r.available) })),
    updates:updates.map((r) => ({ id:r.id,title:r.title,body:r.body,createdAt:iso(r.created_at) })),
  };
}
export async function customerDocument(pool,token,input) {
  const d = z.object({ projectId:uuid,id:uuid,kind:z.enum(['task','handover']) }).strict().parse(input);
  const a = await customer(pool,token), p = await owned(pool,a,d.projectId);
  const ids = d.kind === 'handover' ? await permittedProjects(pool,a,p) : [p.id];
  const [rows] = d.kind === 'task'
    ? await pool.execute('SELECT f.file_name name,f.mime,f.bytes FROM hostinger_task_files f JOIN project_tasks t ON t.id=f.task_id WHERE t.id=? AND t.project_id=?', [d.id,p.id])
    : await pool.execute(`SELECT h.file_name name,f.mime,f.bytes FROM hostinger_handover_files f JOIN project_handovers h ON h.id=f.handover_id WHERE h.id=? AND h.project_id IN (${ids.map(() => '?').join(',')})`, [d.id,...ids]);
  if (!rows[0]) throw new Error('project-not-found');
  return { file:{ name:rows[0].name,mime:rows[0].mime,data:Buffer.from(rows[0].bytes).toString('base64') } };
}