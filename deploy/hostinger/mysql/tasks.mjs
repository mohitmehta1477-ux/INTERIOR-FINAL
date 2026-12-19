/** Node-only. Hostinger project tasks: list, create, progress logs, completion with a private file. */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { actorFor, filterFor } from './projects.mjs';
import { withTransaction } from './transaction.mjs';

const uuid = z.string().uuid(), date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const MAX_FILE = 10 * 1024 * 1024;
const day = (v) => (v ? (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)) : null);

export async function visibleProject(c, actor, projectId, lock = false) {
  const f = await filterFor(c, actor);
  const [rows] = await c.execute(`SELECT p.id,p.department_id,p.owner_id,p.start_date,p.end_date FROM projects p JOIN leads l ON l.id = p.lead_id WHERE p.id = ? AND ${f.sql}${lock ? ' FOR UPDATE' : ''}`, [projectId, ...f.params]);
  if (!rows[0]) throw new Error('project-not-found');
  return rows[0];
}
/** Delivery team only: Super Admin, project owner, department head, project member or same-department employee. */
export async function mayManage(c, actor, p) {
  if (actor.roles.includes('super_admin') || p.owner_id === actor.id) return true;
  const [rows] = await c.execute('SELECT (SELECT COUNT(*) FROM departments d WHERE d.id = ? AND d.head_id = ?) + (SELECT COUNT(*) FROM project_members m WHERE m.project_id = ? AND m.user_id = ?) + (SELECT COUNT(*) FROM profiles pr WHERE pr.id = ? AND pr.is_active = 1 AND pr.department_id IS NOT NULL AND pr.department_id = ?) n', [p.department_id, actor.id, p.id, actor.id, actor.id, p.department_id]);
  return Number(rows[0].n) > 0;
}
async function update(c, actor, projectId, type, title, body) {
  await c.execute('INSERT INTO project_updates (id,project_id,event_type,title,body,actor_id,email_sent,is_internal) VALUES (?,?,?,?,?,?,0,1)', [randomUUID(), projectId, type, title, body, actor.id]);
}
async function taskWithProject(c, actor, taskId, lock = false) {
  const [rows] = await c.execute(`SELECT id,project_id,title,status FROM project_tasks WHERE id = ?${lock ? ' FOR UPDATE' : ''}`, [taskId]);
  if (!rows[0]) throw new Error('task-not-found');
  const p = await visibleProject(c, actor, rows[0].project_id);
  return { t: rows[0], p };
}

export async function listTasks(pool, token, input) {
  const { projectId } = z.object({ projectId: uuid }).strict().parse(input);
  const actor = await actorFor(pool, token);
  const p = await visibleProject(pool, actor, projectId);
  const [tasks] = await pool.execute('SELECT t.id,t.title,t.description,t.deliverable,t.sort_order,t.assigned_to,t.start_date,t.due_date,t.status,t.dates_locked,f.file_name FROM project_tasks t LEFT JOIN hostinger_task_files f ON f.task_id = t.id WHERE t.project_id = ? ORDER BY t.sort_order IS NULL, t.sort_order, t.created_at DESC', [projectId]);
  const [logs] = await pool.execute('SELECT g.id,g.task_id,g.log_date,g.note,pr.full_name FROM project_task_logs g LEFT JOIN profiles pr ON pr.id = g.user_id WHERE g.project_id = ? ORDER BY g.log_date DESC, g.created_at DESC', [projectId]);
  return {
    canManage: await mayManage(pool, actor, p),
    projectStart: day(p.start_date), projectEnd: day(p.end_date),
    tasks: tasks.map((t) => ({
      id: t.id, title: t.title, description: t.description ?? null, deliverable: t.deliverable ?? null,
      status: t.status, startDate: day(t.start_date), dueDate: day(t.due_date), fileName: t.file_name ?? null,
      logs: logs.filter((l) => l.task_id === t.id).map((l) => ({ id: l.id, date: day(l.log_date), note: l.note, author: l.full_name ?? null })),
    })),
  };
}

export async function createTask(pool, token, input) {
  const d = z.object({ projectId: uuid, title: z.string().trim().min(2).max(200), startDate: date, dueDate: date }).strict().parse(input);
  if (d.dueDate < d.startDate) throw new Error('task-dates-invalid');
  return withTransaction(pool, async (c) => {
    const actor = await actorFor(c, token);
    const p = await visibleProject(c, actor, d.projectId, true);
    if (!await mayManage(c, actor, p)) throw new Error('permission-denied');
    const end = day(p.end_date), start = day(p.start_date);
    if (!end) throw new Error('project-end-date-required');
    if ((start && d.startDate < start) || d.dueDate > end) throw new Error('task-outside-project-dates');
    const id = randomUUID();
    await c.execute("INSERT INTO project_tasks (id,project_id,title,start_date,due_date,status,created_by) VALUES (?,?,?,?,?,'todo',?)", [id, d.projectId, d.title, d.startDate, d.dueDate, actor.id]);
    await update(c, actor, d.projectId, 'task_assigned', `Task created: ${d.title}`, `${d.startDate} to ${d.dueDate}`);
    return { id };
  });
}

export async function setTaskStatus(pool, token, input) {
  const d = z.object({ taskId: uuid, status: z.enum(['todo', 'in_progress']) }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const actor = await actorFor(c, token);
    const { t, p } = await taskWithProject(c, actor, d.taskId, true);
    if (!await mayManage(c, actor, p)) throw new Error('permission-denied');
    if (t.status === 'done') throw new Error('task-already-done');
    await c.execute('UPDATE project_tasks SET status = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [d.status, t.id]);
    return { ok: true };
  });
}

export async function addTaskLog(pool, token, input) {
  const d = z.object({ taskId: uuid, date, note: z.string().trim().min(2).max(2000) }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const actor = await actorFor(c, token);
    const { t, p } = await taskWithProject(c, actor, d.taskId);
    if (!await mayManage(c, actor, p)) throw new Error('permission-denied');
    await c.execute('INSERT INTO project_task_logs (id,task_id,project_id,user_id,log_date,note) VALUES (?,?,?,?,?,?)', [randomUUID(), t.id, p.id, actor.id, d.date, d.note]);
    return { ok: true };
  });
}

function signatureOk(mime, b) {
  if (mime === 'application/pdf') return b.subarray(0, 5).toString('latin1') === '%PDF-';
  if (mime === 'image/png') return b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  return false;
}

/** Completion requires a JPG, PNG or PDF deliverable (up to 10 MB); file and status commit together. */
export async function completeTask(pool, token, input) {
  const d = z.object({ taskId: uuid, file: z.object({ name: z.string().trim().min(1).max(200), type: z.enum(['application/pdf', 'image/png', 'image/jpeg']), dataBase64: z.string().max(14_000_000) }).strict() }).strict().parse(input);
  const bytes = Buffer.from(d.file.dataBase64, 'base64');
  if (!bytes.length || bytes.length > MAX_FILE) throw new Error('task-file-invalid');
  if (!signatureOk(d.file.type, bytes)) throw new Error('task-file-invalid');
  return withTransaction(pool, async (c) => {
    const actor = await actorFor(c, token);
    const { t, p } = await taskWithProject(c, actor, d.taskId, true);
    if (!await mayManage(c, actor, p)) throw new Error('permission-denied');
    if (t.status === 'done') return { ok: true };
    const name = d.file.name.replace(/[^\w.\- ]/g, '_');
    await c.execute('INSERT INTO hostinger_task_files (task_id,file_name,mime,bytes,uploaded_by) VALUES (?,?,?,?,?)', [t.id, name, d.file.type, bytes, actor.id]);
    await c.execute("UPDATE project_tasks SET status = 'done', attachment_name = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?", [name, t.id]);
    await update(c, actor, p.id, 'task_done', `Task completed: ${t.title}`, `File: ${name}`);
    return { ok: true };
  });
}

export async function readTaskFile(pool, token, input) {
  const { taskId } = z.object({ taskId: uuid }).strict().parse(input);
  const actor = await actorFor(pool, token);
  await taskWithProject(pool, actor, taskId);
  const [rows] = await pool.execute('SELECT file_name,mime,bytes FROM hostinger_task_files WHERE task_id = ?', [taskId]);
  if (!rows[0]) throw new Error('task-not-found');
  return { name: rows[0].file_name, mime: rows[0].mime, data: Buffer.from(rows[0].bytes).toString('base64') };
}
