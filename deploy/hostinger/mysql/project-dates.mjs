/** Node-only. Hostinger planned dates: set once, then locked. Change requests need the customer portal (later slice). */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { actorFor } from './projects.mjs';
import { mayManage, visibleProject } from './tasks.mjs';
import { withTransaction } from './transaction.mjs';
import { assertDateRange, setExecutionDates } from './execution-dates.mjs';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const day = (v) => (v ? (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)) : null);

export async function datePermission(pool, token, input) {
  const { projectId } = z.object({ projectId: z.string().uuid() }).strict().parse(input);
  const actor = await actorFor(pool, token);
  const p = await visibleProject(pool, actor, projectId);
  const [rows] = await pool.execute('SELECT parent_project_id,owner_id,end_date,status FROM projects WHERE id = ?', [projectId]);
  const r = rows[0];
  const open = !r.end_date && !['closed', 'completed', 'cancelled'].includes(r.status);
  // Execution: only the assigned Site Engineer (enforced again in setExecutionDates).
  const allowed = open && (r.parent_project_id ? r.owner_id === actor.id : await mayManage(pool, actor, p));
  return { allowed, isExecution: Boolean(r.parent_project_id) };
}

export async function setProjectDates(pool, token, input) {
  const d = z.object({ projectId: z.string().uuid(), endDate: date, startDate: date.optional() }).strict().parse(input);
  const actor = await actorFor(pool, token);
  const [kind] = await pool.execute('SELECT parent_project_id FROM projects WHERE id = ?', [d.projectId]);
  if (!kind[0]) throw new Error('project-not-found');
  if (kind[0].parent_project_id) {
    if (!d.startDate) throw new Error('valid-date-required');
    await visibleProject(pool, actor, d.projectId);
    return setExecutionDates(pool, token, d.projectId, d.startDate, d.endDate);
  }
  return withTransaction(pool, async (c) => {
    const p = await visibleProject(c, actor, d.projectId, true);
    if (!await mayManage(c, actor, p)) throw new Error('permission-denied');
    const [rows] = await c.execute('SELECT start_date,end_date,status,created_at FROM projects WHERE id = ? FOR UPDATE', [d.projectId]);
    const r = rows[0];
    if (r.end_date) throw new Error('execution-dates-locked');
    if (['closed', 'completed', 'cancelled'].includes(r.status)) throw new Error('project-not-active');
    // Design start is fixed at the advance confirmation day.
    const start = day(r.start_date) ?? new Date(r.created_at).toISOString().slice(0, 10);
    assertDateRange(start, d.endDate);
    await c.execute('UPDATE projects SET start_date = ?, end_date = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [start, d.endDate, d.projectId]);
    await c.execute('INSERT INTO project_updates (id,project_id,event_type,title,body,actor_id,email_sent,is_internal) VALUES (?,?,?,?,?,?,0,0)', [randomUUID(), d.projectId, 'end_date_set', 'Planned completion date set', d.endDate, actor.id]);
    return { projectId: d.projectId, start, end: d.endDate };
  });
}
