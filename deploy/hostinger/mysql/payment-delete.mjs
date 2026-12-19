/** Node-only. Super Admin removes a Finance desk payment with its link, proof, receipt, refunds and history. */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { resolveSession, requireRole } from './auth.mjs';
import { withTransaction } from './transaction.mjs';

export async function deletePayment(pool, token, input) {
  const { requestId } = z.object({ requestId: z.string().uuid() }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const actor = await resolveSession(c, token);
    if (!actor) throw new Error('not-signed-in');
    requireRole(actor, ['super_admin']);
    const [lookup] = await c.execute('SELECT lead_id, quotation_id FROM payment_requests WHERE id = ?', [requestId]);
    if (!lookup[0]) throw new Error('payment-not-found');
    // Same lead -> quotation -> request lock order as confirmation, so a delete cannot race it.
    await c.execute('SELECT id FROM leads WHERE id = ? FOR UPDATE', [lookup[0].lead_id]);
    await c.execute('SELECT id FROM quotations WHERE id = ? FOR UPDATE', [lookup[0].quotation_id]);
    const [rows] = await c.execute('SELECT id, customer_name, amount, status, purpose, project_id, project_payment_id FROM payment_requests WHERE id = ? FOR UPDATE', [requestId]);
    const r = rows[0];
    if (!r) throw new Error('payment-not-found');
    if (r.status === 'confirmed') {
      if (r.purpose === 'balance') {
        // The instalment is owed again once its confirmed payment is gone.
        if (r.project_payment_id) await c.execute("UPDATE project_payments SET status = 'pending', paid_at = NULL, recorded_by = NULL, reference = NULL, updated_at = UTC_TIMESTAMP(6) WHERE id = ?", [r.project_payment_id]);
      } else if (r.project_id) {
        // A confirmed advance is what opened the project; removing it alone would leave a project with no payment behind it.
        const [projects] = await c.execute('SELECT id FROM projects WHERE id = ?', [r.project_id]);
        if (projects.length) throw new Error('payment-opened-project');
      }
    }
    await c.execute('DELETE FROM hostinger_payment_links WHERE payment_request_id = ?', [requestId]);
    await c.execute('DELETE FROM hostinger_payment_proofs WHERE payment_request_id = ?', [requestId]);
    await c.execute('DELETE FROM receipts WHERE payment_request_id = ?', [requestId]);
    await c.execute('DELETE FROM refund_requests WHERE payment_request_id = ?', [requestId]);
    await c.execute('DELETE FROM payment_events WHERE payment_request_id = ?', [requestId]);
    await c.execute('DELETE FROM payment_requests WHERE id = ?', [requestId]);
    await c.execute("INSERT INTO audit_logs (id, actor_id, entity_type, entity_id, entity_label, action, old_value) VALUES (?, ?, 'payment', ?, ?, 'deleted', ?)", [randomUUID(), actor.id, requestId, r.customer_name, `${r.status} · ${String(r.amount)}`]);
    return { ok: true };
  });
}
