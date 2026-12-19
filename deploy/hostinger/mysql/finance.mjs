import { randomUUID } from 'node:crypto';
import { withTransaction } from './transaction.mjs';
import { requireActor } from './execution-access.mjs';
import { amount, remainingStages } from './money.mjs';

export function mayConfirm(actor, assignedTo) {
  return actor.roles.includes('super_admin') || (actor.roles.some((r) => ['finance_head', 'finance_manager', 'finance_executive'].includes(r)) && (actor.roles.includes('finance_head') || actor.roles.includes('finance_manager') || assignedTo === actor.id));
}
async function initializeExecution(connection, quoteId, reference) {
  const [quotes] = await connection.execute('SELECT * FROM quotations WHERE id = ? FOR UPDATE', [quoteId]);
  const q = quotes[0];
  if (!q || q.purpose !== 'Execution') throw new Error('execution-quotation-required');
  const [children] = await connection.execute('SELECT id,name,parent_project_id FROM projects WHERE quotation_id = ? FOR UPDATE', [q.id]);
  if (children[0]) {
    if (!children[0].parent_project_id || q.status !== 'paid') throw new Error('execution-recovery-required');
    return { alreadyPaid: true, projectId: children[0].id, projectName: children[0].name };
  }
  if (q.status === 'paid') throw new Error('execution-recovery-required');
  if (q.status !== 'approved') throw new Error('approved-quotation-required');
  const stages = remainingStages(q);
  const [parents] = await connection.execute('SELECT * FROM projects WHERE id = ? FOR UPDATE', [q.project_id]);
  const parent = parents[0];
  if (!parent || parent.parent_project_id) throw new Error('original-design-project-required');
  const [handovers] = await connection.execute("SELECT id FROM project_handovers WHERE project_id = ? AND status = 'approved_execution' FOR UPDATE", [parent.id]);
  if (!handovers.length) throw new Error('customer-execution-approval-required');
  const [departments] = await connection.execute("SELECT d.id,CASE WHEN pr.is_active = 1 THEN d.head_id ELSE NULL END AS head_id FROM departments d LEFT JOIN profiles pr ON pr.id = d.head_id WHERE LOWER(d.name) = 'construction' ORDER BY d.id LIMIT 1 FOR UPDATE");
  const department = departments[0];
  const id = randomUUID();
  const name = `${parent.name.split(' — ')[0]} — Execution`;
  await connection.execute('INSERT INTO projects (id,name,lead_id,quotation_id,parent_project_id,customer_name,customer_email,customer_user_id,department_id,owner_id,services,total_amount,advance_paid,status,start_date,notify_customer,awaiting_construction_head) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,1,?)', [id, name, parent.lead_id, q.id, parent.id, parent.customer_name, parent.customer_email, parent.customer_user_id, department?.id ?? null, department?.head_id ?? null, typeof q.items === 'string' ? q.items : JSON.stringify(q.items), q.total_amount, q.advance_amount, 'in_progress', department?.head_id ? 0 : 1]);
  for (const stage of stages) await connection.execute('INSERT INTO project_payments (id,project_id,stage,amount,status,notes) VALUES (?,?,?,?,?,?)', [randomUUID(), id, stage.stage, stage.amount, 'pending', 'Auto-created from quotation payment terms']);
  await connection.execute('INSERT INTO project_assignments (id,project_id,to_department_id,to_owner_id,note) VALUES (?,?,?,?,?)', [randomUUID(), id, department?.id ?? null, department?.head_id ?? null, department?.head_id ? 'Execution paid — assigned to Construction Head' : 'Execution paid — awaiting Construction Head']);
  await connection.execute("UPDATE quotations SET status = 'paid',paid_at = UTC_TIMESTAMP(6),payment_reference = ?,project_id = ?,updated_at = UTC_TIMESTAMP(6) WHERE id = ?", [reference, id, q.id]);
  await connection.execute("UPDATE payment_requests SET project_id = ? WHERE quotation_id = ? AND purpose <> 'balance'", [id, q.id]);
  await connection.execute('UPDATE payment_events SET project_id = ? WHERE quotation_id = ?', [id, q.id]);
  await connection.execute("UPDATE project_handovers SET execution_assigned_at = UTC_TIMESTAMP(6) WHERE project_id = ? AND status = 'approved_execution' AND execution_assigned_at IS NULL", [parent.id]);
  await connection.execute('INSERT INTO project_updates (id,project_id,event_type,title,body,is_internal,email_sent) VALUES (?,?,?,?,?,0,0)', [randomUUID(), id, 'execution_started', 'Execution project started', 'Execution payment confirmed. Your project has been created.']);
  const recipients = department?.head_id ? [{ user_id: department.head_id }] : (await connection.execute("SELECT DISTINCT user_id FROM user_roles WHERE role = 'super_admin'"))[0];
  for (const recipient of recipients) await connection.execute('INSERT INTO notifications (id,user_id,title,body,link,is_read) VALUES (?,?,?,?,?,0)', [randomUUID(), recipient.user_id, department?.head_id ? 'New execution project assigned' : 'Construction Head needed', name, department?.head_id ? `/projects/${id}` : '/settings']);
  return { alreadyPaid: false, projectId: id, projectName: name };
}
/** Execution advance and project stages only. Lead-quote finalization is deliberately not routed here. */
export async function confirmExecutionPayment(pool, token, requestId, notes = null) {
  const actor = await requireActor(pool, token);
  return withTransaction(pool, (connection) => confirmExecutionInTransaction(connection, actor, requestId, notes));
}
/** Shared locked operation: caller owns the transaction so receipt/event writes are atomic too. */
export async function confirmExecutionInTransaction(connection, actor, requestId, notes = null) {
    const [requests] = await connection.execute('SELECT * FROM payment_requests WHERE id = ? FOR UPDATE', [requestId]);
    const request = requests[0];
    if (!request || !mayConfirm(actor, request.assigned_to)) throw new Error('assigned-finance-required');
    if (request.status === 'confirmed') return { alreadyPaid: true, projectId: request.project_id };
    if (!['pending', 'assigned'].includes(request.status)) throw new Error('payment-not-pending');
    const reference = `${String(request.method).toUpperCase()}-${request.id.slice(0, 8).toUpperCase()}`;
    let result;
    if (request.purpose === 'balance') {
      if (!request.project_id || !request.project_payment_id) throw new Error('quotation-stage-required');
      const [projects] = await connection.execute('SELECT id,parent_project_id FROM projects WHERE id = ? FOR UPDATE', [request.project_id]);
      if (!projects[0]?.parent_project_id) throw new Error('execution-project-required');
      const [stages] = await connection.execute('SELECT amount,status FROM project_payments WHERE id = ? AND project_id = ? FOR UPDATE', [request.project_payment_id, request.project_id]);
      const stage = stages[0];
      if (!stage || stage.status !== 'pending' || amount(stage.amount).minus(amount(request.amount)).abs().gte('0.5')) throw new Error('stage-settled-or-mismatch');
      await connection.execute("UPDATE project_payments SET status = 'paid',paid_at = UTC_TIMESTAMP(6),recorded_by = ?,reference = ?,updated_at = UTC_TIMESTAMP(6) WHERE id = ?", [actor.id, reference, request.project_payment_id]);
      result = { alreadyPaid: false, projectId: request.project_id };
    } else {
      const [quotes] = await connection.execute('SELECT advance_amount,purpose FROM quotations WHERE id = ? FOR UPDATE', [request.quotation_id]);
      if (quotes[0]?.purpose !== 'Execution' || amount(quotes[0].advance_amount).minus(amount(request.amount)).abs().gte('0.5')) throw new Error('execution-advance-mismatch');
      result = await initializeExecution(connection, request.quotation_id, reference);
    }
    await connection.execute("UPDATE payment_requests SET status = 'confirmed',notes = ?,confirmed_by = ?,confirmed_at = UTC_TIMESTAMP(6),project_id = ? WHERE id = ?", [notes, actor.id, result.projectId, request.id]);
    return result;
}