/** Node-only. Hostinger design handover: team sends a private document; customer decides via an expiring private link. */
import { randomUUID, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { actorFor } from './projects.mjs';
import { mayManage, visibleProject } from './tasks.mjs';
import { withTransaction } from './transaction.mjs';
import { queueLeadEmail } from './lead-email.mjs';
import { executionClosureChecks, assertExecutionReady } from './execution-closure.mjs';

const uuid = z.string().uuid(), capability = z.string().regex(/^[a-f0-9]{48}$/);
const MAX = 10 * 1024 * 1024, VALID_DAYS = 14;
const iso = (v) => (v ? new Date(v).toISOString() : null);

function signatureOk(mime, b) {
  if (mime === 'application/pdf') return b.subarray(0, 5).toString('latin1') === '%PDF-';
  if (mime === 'image/png') return b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  return false;
}
async function update(c, projectId, actorId, type, title, body, internal) {
  await c.execute('INSERT INTO project_updates (id,project_id,event_type,title,body,actor_id,email_sent,is_internal) VALUES (?,?,?,?,?,?,0,?)', [randomUUID(), projectId, type, title, body, actorId, internal ? 1 : 0]);
}

export async function listHandovers(pool, token, input) {
  const { projectId } = z.object({ projectId: uuid }).strict().parse(input);
  const actor = await actorFor(pool, token);
  const p = await visibleProject(pool, actor, projectId);
  const [rows] = await pool.execute('SELECT h.id,h.kind,h.note,h.file_name,h.status,h.customer_note,h.decided_at,h.created_at,l.token,l.expires_at FROM project_handovers h LEFT JOIN hostinger_handover_links l ON l.handover_id = h.id WHERE h.project_id = ? ORDER BY h.created_at DESC', [projectId]);
  const [kind] = await pool.execute('SELECT parent_project_id FROM projects WHERE id = ?', [projectId]);
  const manage = await mayManage(pool, actor, p);
  const isExecution = Boolean(kind[0].parent_project_id);
  const checks = isExecution ? await executionClosureChecks(pool, projectId) : null;
  const [state] = await pool.execute('SELECT status FROM projects WHERE id=?', [projectId]);
  return {
    canSend: manage && !['completed','closed','cancelled'].includes(state[0].status) && (!checks || Object.values(checks).every(Boolean)) && !rows.some((r) => ['pending', 'approved_closed', 'approved_execution'].includes(r.status)),
    isExecution, checks,
    handovers: rows.map((r) => ({ id: r.id, kind: r.kind, note: r.note ?? null, fileName: r.file_name, status: r.status, customerNote: r.customer_note ?? null, decidedAt: iso(r.decided_at), createdAt: iso(r.created_at), reviewToken: manage && r.status === 'pending' ? r.token ?? null : null, linkExpiresAt: iso(r.expires_at) })),
  };
}

export async function sendHandover(pool, token, input, origin) {
  const d = z.object({ projectId: uuid, note: z.string().trim().max(1000).optional(), file: z.object({ name: z.string().trim().min(1).max(200), type: z.enum(['application/pdf', 'image/png', 'image/jpeg']), dataBase64: z.string().max(14_000_000) }).strict() }).strict().parse(input);
  const bytes = Buffer.from(d.file.dataBase64, 'base64');
  if (!bytes.length || bytes.length > MAX || !signatureOk(d.file.type, bytes)) throw new Error('handover-file-invalid');
  return withTransaction(pool, async (c) => {
    const actor = await actorFor(c, token);
    const p = await visibleProject(c, actor, d.projectId, true);
    if (!await mayManage(c, actor, p)) throw new Error('permission-denied');
    const [rows] = await c.execute('SELECT name,customer_email,customer_name,parent_project_id,status FROM projects WHERE id = ?', [d.projectId]);
    const project = rows[0];
    if (project.parent_project_id) {
      const [guards] = await c.execute("SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND TRIGGER_NAME='hostinger_execution_closure_guard'");
      if (!guards[0]) throw new Error('execution-closure-setup-required');
      await assertExecutionReady(c, d.projectId);
    }
    if (['completed', 'closed', 'cancelled'].includes(project.status)) throw new Error('project-not-active');
    if (!project.customer_email) throw new Error('customer-email-required');
    const [open] = await c.execute("SELECT status FROM project_handovers WHERE project_id = ? AND status IN ('pending','approved_closed','approved_execution') LIMIT 1", [d.projectId]);
    if (open[0]) throw new Error(open[0].status === 'pending' ? 'handover-already-pending' : 'handover-already-approved');
    const id = randomUUID(), capabilityToken = randomBytes(24).toString('hex');
    const name = d.file.name.replace(/[^\w.\- ]/g, '_');
    await c.execute("INSERT INTO project_handovers (id,project_id,requested_by,kind,note,file_path,file_name,status,migration_pending_project) VALUES (?,?,?,?,?,?,?,'pending',?)", [id, d.projectId, actor.id, project.parent_project_id ? 'execution_final' : 'design', d.note || null, `hostinger:${id}`, name, d.projectId]);
    await c.execute('INSERT INTO hostinger_handover_files (handover_id,mime,bytes) VALUES (?,?,?)', [id, d.file.type, bytes]);
    await c.execute(`INSERT INTO hostinger_handover_links (handover_id,token,expires_at) VALUES (?,?,TIMESTAMPADD(DAY,${VALID_DAYS},UTC_TIMESTAMP(6)))`, [id, capabilityToken]);
    await update(c, d.projectId, actor.id, 'handover_requested', 'Project handover sent for customer approval', d.note || `Document: ${name}`, false);
    const url = `${origin}/handover/${capabilityToken}`;
    await queueLeadEmail(c, `handover:${id}:sent`, project.customer_email, `Project handover ready — ${project.name}`, `Dear ${project.customer_name ?? 'Customer'},\n\nYour complete project documents for ${project.name} are ready for handover.\n${d.note ? `\n${d.note}\n` : ''}\nReview the documents here: ${url}\n\n${project.parent_project_id ? 'Approve the final site handover or describe the changes you need.' : 'You can close the project or ask us for an execution (construction) quotation.'} This link is valid for ${VALID_DAYS} days.\n\nInterior Home Expert`);
    return { id, url };
  });
}

export async function readHandoverFile(pool, token, input) {
  const { handoverId } = z.object({ handoverId: uuid }).strict().parse(input);
  const actor = await actorFor(pool, token);
  const [rows] = await pool.execute('SELECT h.project_id,h.file_name,f.mime,f.bytes FROM project_handovers h JOIN hostinger_handover_files f ON f.handover_id = h.id WHERE h.id = ?', [handoverId]);
  if (!rows[0]) throw new Error('handover-not-found');
  await visibleProject(pool, actor, rows[0].project_id);
  return { name: rows[0].file_name, mime: rows[0].mime, data: Buffer.from(rows[0].bytes).toString('base64') };
}

async function byToken(c, t, lock = false) {
  const [rows] = await c.execute(`SELECT h.id,h.kind,h.project_id,h.status,h.note,h.file_name,h.requested_by,h.customer_note,h.decided_at,l.expires_at <= UTC_TIMESTAMP(6) expired,p.name,p.customer_name,p.customer_email,p.owner_id,p.department_id FROM hostinger_handover_links l JOIN project_handovers h ON h.id = l.handover_id JOIN projects p ON p.id = h.project_id WHERE l.token = ?${lock ? ' FOR UPDATE' : ''}`, [t]);
  if (!rows[0]) throw new Error('handover-not-found');
  return rows[0];
}
/** Allowlisted public view: no internal identities, amounts or other projects. */
export async function readPublicHandover(pool, input) {
  const { token } = z.object({ token: capability }).strict().parse(input);
  const h = await byToken(pool, token);
  if (h.status === 'pending' && h.expired) throw new Error('handover-link-expired');
  return { kind:h.kind, projectName: h.name, customerName: h.customer_name ?? null, note: h.note ?? null, fileName: h.file_name, status: h.status, customerNote: h.customer_note ?? null, decidedAt: iso(h.decided_at) };
}
export async function publicHandoverFile(pool, input) {
  const { token } = z.object({ token: capability }).strict().parse(input);
  const h = await byToken(pool, token);
  if (h.status === 'pending' && h.expired) throw new Error('handover-link-expired');
  const [rows] = await pool.execute('SELECT mime,bytes FROM hostinger_handover_files WHERE handover_id = ?', [h.id]);
  if (!rows[0]) throw new Error('handover-not-found');
  return { name: h.file_name, mime: rows[0].mime, data: Buffer.from(rows[0].bytes).toString('base64') };
}
export async function decidePublicHandover(pool, input, origin) {
  const d = z.object({ token: capability, decision: z.enum(['close', 'execution', 'reject']), note: z.string().trim().max(1000).optional() }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const h = await byToken(c, d.token, true);
    if (h.kind === 'execution_final' && d.decision === 'execution') throw new Error('handover-decision-invalid');
    if (d.decision === 'reject' && (h.kind !== 'execution_final' || !d.note)) throw new Error('handover-changes-required');
    const status = d.decision === 'reject' ? 'rejected' : d.decision === 'close' ? 'approved_closed' : 'approved_execution';
    const [locked] = await c.execute('SELECT status FROM project_handovers WHERE id = ? FOR UPDATE', [h.id]);
    if (locked[0].status !== 'pending') {
      const same = locked[0].status === status;
      if (same) return { status: locked[0].status };
      throw new Error('handover-not-pending');
    }
    if (h.expired) throw new Error('handover-link-expired');
    if (h.kind === 'execution_final' && d.decision === 'close') await assertExecutionReady(c, h.project_id);
    await c.execute('UPDATE project_handovers SET status = ?, customer_note = ?, decided_at = UTC_TIMESTAMP(6), migration_pending_project = NULL, updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [status, d.note || null, h.id]);
    if (d.decision === 'close') await c.execute("UPDATE projects SET status = 'completed', updated_at = UTC_TIMESTAMP(6) WHERE id = ?", [h.project_id]);
    await update(c, h.project_id, null, 'handover_decided', d.decision === 'reject' ? 'Final handover — customer requested changes' : d.decision === 'close' ? 'Handover approved — project closed' : 'Handover approved — execution quotation requested', d.note || null, false);
    const people = new Set([h.requested_by, h.owner_id].filter(Boolean));
    if (h.department_id) { const [dh] = await c.execute('SELECT head_id FROM departments WHERE id = ?', [h.department_id]); if (dh[0]?.head_id) people.add(dh[0].head_id); }
    const [members] = await c.execute('SELECT user_id FROM project_members WHERE project_id=?', [h.project_id]);
    for (const m of members) people.add(m.user_id);
    for (const u of people) await c.execute('INSERT INTO notifications (id,user_id,title,body,link,is_read) VALUES (?,?,?,?,?,0)', [randomUUID(), u, d.decision === 'reject' ? 'Customer requested final changes' : d.decision === 'close' ? 'Customer approved handover — project closed' : 'Customer wants execution quotation', `${h.name}: handover decision recorded.`, `/projects/${h.project_id}`]);
    if (h.kind === 'execution_final' && d.decision === 'close') await queueLeadEmail(c, `handover:${h.id}:closed`, h.customer_email, `Project completed — ${h.name}`, `Dear ${h.customer_name ?? 'Customer'},\n\nThank you for approving the final site handover. ${h.name} is now complete. Your final document remains available at ${origin}/handover/${d.token}.\n\nInterior Home Expert`);
    return { status };
  });
}
