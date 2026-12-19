/** Node-only. Super Admin project deletion: the project and all its records, payments included (user decision, 17 Dec). */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { requireRole } from './auth.mjs';
import { withTransaction } from './transaction.mjs';
import { actorFor } from './projects.mjs';

const TASKS = 'SELECT id FROM project_tasks WHERE project_id = ?';
const HANDOVERS = 'SELECT id FROM project_handovers WHERE project_id = ?';
const DATE_REQUESTS = 'SELECT id FROM project_date_requests WHERE project_id = ?';
const ESCALATIONS = 'SELECT id FROM escalations WHERE project_id = ?';
const REQUESTS = 'SELECT id FROM payment_requests WHERE project_id = ?';
/** Order matters: private file rows first, then their parents, then rows keyed by project. */
const REMOVE = [
  `DELETE FROM hostinger_task_files WHERE task_id IN (${TASKS})`,
  `DELETE FROM hostinger_handover_files WHERE handover_id IN (${HANDOVERS})`,
  `DELETE FROM hostinger_handover_links WHERE handover_id IN (${HANDOVERS})`,
  `DELETE FROM hostinger_date_request_links WHERE request_id IN (${DATE_REQUESTS})`,
  `DELETE FROM hostinger_escalation_files WHERE attachment_id IN (SELECT id FROM escalation_attachments WHERE escalation_id IN (${ESCALATIONS}))`,
  `DELETE FROM escalation_attachments WHERE escalation_id IN (${ESCALATIONS})`,
  'DELETE FROM escalation_events WHERE project_id = ?',
  'DELETE FROM escalations WHERE project_id = ?',
  'DELETE FROM hostinger_site_visit_photos WHERE project_id = ?',
  'DELETE FROM project_assignments WHERE project_id = ?',
  'DELETE FROM project_files WHERE project_id = ?',
  'DELETE FROM project_members WHERE project_id = ?',
  'DELETE FROM project_updates WHERE project_id = ?',
  'DELETE FROM vendor_bids WHERE project_id = ?',
  // Payment records go with the project: links and proofs first, then refunds, events and the requests.
  `DELETE FROM hostinger_payment_links WHERE payment_request_id IN (${REQUESTS})`,
  `DELETE FROM hostinger_payment_proofs WHERE payment_request_id IN (${REQUESTS})`,
  `DELETE FROM receipts WHERE payment_request_id IN (${REQUESTS})`,
  `DELETE FROM refund_requests WHERE project_id = ? OR payment_request_id IN (${REQUESTS})`,
  `DELETE FROM payment_events WHERE project_id = ? OR payment_request_id IN (${REQUESTS})`,
  'DELETE FROM payment_requests WHERE project_id = ?',
  'UPDATE quotations SET project_id = NULL WHERE project_id = ?',
  'DELETE FROM project_payments WHERE project_id = ?',
  // Tasks, task logs, handovers, date requests and site visit requests go with the project (cascade).
  'DELETE FROM projects WHERE id = ?',
];

export async function deleteProject(pool, token, input) {
  const { projectId } = z.object({ projectId: z.string().uuid() }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const actor = await actorFor(c, token);
    requireRole(actor, ['super_admin']);
    const [rows] = await c.execute('SELECT id, name FROM projects WHERE id = ? FOR UPDATE', [projectId]);
    if (!rows[0]) throw new Error('project-not-found');
    const [kids] = await c.execute('SELECT id FROM projects WHERE parent_project_id = ? LIMIT 1', [projectId]);
    if (kids.length) throw new Error('project-has-execution');
    for (const sql of REMOVE) await c.execute(sql, Array(sql.split('?').length - 1).fill(projectId));
    await c.execute("INSERT INTO audit_logs (id, actor_id, entity_type, entity_id, entity_label, action) VALUES (?, ?, 'project', ?, ?, 'deleted')", [randomUUID(), actor.id, projectId, rows[0].name]);
    return { ok: true };
  });
}
