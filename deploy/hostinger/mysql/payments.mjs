import { randomUUID, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { resolveSession } from './auth.mjs';
import { leadActor, accessible, scope, visibility } from './leads.mjs';
import { withTransaction } from './transaction.mjs';
import { amount, remainingStages } from './money.mjs';
import { mayConfirm, confirmExecutionInTransaction } from './finance.mjs';
import { queueLeadEmail } from './lead-email.mjs';
import { ensureCustomer } from './customer-accounts.mjs';
import { readPaymentSettings } from './ops.mjs';

const uuid = z.string().uuid(), capability = z.string().regex(/^[a-f0-9]{48}$/);
const leaders = ['super_admin','finance_head','finance_manager'];
const finance = [...leaders,'finance_executive'];
const parseJson = (v) => typeof v === 'string' ? JSON.parse(v) : v;
async function actorFor(c, token) {
 const actor = await resolveSession(c,token);
 if (!actor) throw new Error('not-signed-in');
 return actor;
}
async function financeActor(c,token) {
 const actor = await actorFor(c,token);
 if (!actor.roles.some((r) => finance.includes(r))) throw new Error('permission-denied');
 return actor;
}
async function event(c,actor,r,action,note = null) {
 await c.execute('INSERT INTO payment_events (id,payment_request_id,quotation_id,project_id,actor_id,actor_side,action,amount,note) VALUES (?,?,?,?,?,?,?,?,?)',[randomUUID(),r.id,r.quotation_id,r.project_id ?? null,actor?.id ?? null,actor ? 'employee':'customer',action,r.amount,note]);
}
async function visibleRequest(c,actor,id,lock = false) {
 const [rows] = await c.execute(`SELECT * FROM payment_requests WHERE id = ? ${lock ? 'FOR UPDATE':''}`,[id]);
 const r = rows[0]; if (!r) throw new Error('payment-not-found');
 if (actor.roles.some((v) => leaders.includes(v))) return r;
 if (actor.roles.includes('finance_executive')) {
  if (r.assigned_to !== actor.id && r.confirmed_by !== actor.id) throw new Error('permission-denied');
 } else if (actor.roles.includes('sales_head')) {
  await accessible(c,actor,r.lead_id);
 } else throw new Error('permission-denied');
 return r;
}
export async function listPayments(pool,token) {
 const actor = await actorFor(pool,token);
 let filter = { sql:'1=1',params:[] };
 if (!actor.roles.some((r) => leaders.includes(r))) {
  if (actor.roles.includes('finance_executive')) filter = { sql:"(r.assigned_to = ? OR r.confirmed_by = ? OR (r.assigned_to IS NULL AND r.status = 'pending'))",params:[actor.id,actor.id] };
  else if (actor.roles.includes('sales_head')) filter = visibility(await scope(pool,actor));
  else throw new Error('permission-denied');
 }
 const [rows] = await pool.execute(`SELECT r.id,r.quotation_id,r.customer_name,r.customer_email,r.amount,r.method,r.purpose,r.status,r.assigned_to,r.confirmed_by,r.customer_note,r.notes,r.project_id,r.created_at,r.confirmed_at,h.token public_token,h.submitted_at,EXISTS(SELECT 1 FROM hostinger_payment_proofs p WHERE p.payment_request_id = r.id) has_proof FROM payment_requests r JOIN leads l ON l.id = r.lead_id LEFT JOIN hostinger_payment_links h ON h.payment_request_id = r.id WHERE ${filter.sql} ORDER BY r.created_at DESC,r.id LIMIT 500`,filter.params);
 return rows.map((r) => ({ ...r,amount:String(r.amount),has_proof:Boolean(r.has_proof),created_at:new Date(r.created_at).toISOString(),confirmed_at:r.confirmed_at ? new Date(r.confirmed_at).toISOString():null }));
}
export async function createPaymentLink(pool,token,input,origin) {
 const data = z.object({ quotationId:uuid,stageId:uuid.optional() }).strict().parse(input);
 return withTransaction(pool,async (c) => {
  const actor = await actorFor(c,token);
  const [lookup] = await c.execute('SELECT lead_id FROM quotations WHERE id = ?',[data.quotationId]);
  if (!lookup[0]) throw new Error('quotation-not-found');
  // Same lead -> quotation lock order as revisions and customer delivery.
  if (actor.roles.some((v) => leaders.includes(v))) await c.execute('SELECT id FROM leads WHERE id = ? FOR UPDATE',[lookup[0].lead_id]);
  else { await leadActor(c,token); await accessible(c,actor,lookup[0].lead_id,true); }
  const [quotes] = await c.execute('SELECT * FROM quotations WHERE id = ? FOR UPDATE',[data.quotationId]);
  const q = quotes[0];
  if (q.superseded_at || (!data.stageId && q.status !== 'approved') || (data.stageId && q.status !== 'paid')) throw new Error('approved-quotation-required');
  let value = q.advance_amount, projectId = q.project_id ?? null;
  if (data.stageId) {
   const [stages] = await c.execute('SELECT pp.amount,pp.status,pp.project_id FROM project_payments pp JOIN projects p ON p.id = pp.project_id WHERE pp.id = ? AND p.quotation_id = ? FOR UPDATE',[data.stageId,q.id]);
   if (!stages[0] || stages[0].status !== 'pending') throw new Error('stage-settled-or-mismatch');
   value = stages[0].amount; projectId = stages[0].project_id;
  }
  if (amount(value).lte(0)) throw new Error('payment-amount-invalid');
  const [existing] = await c.execute("SELECT r.id,h.token FROM payment_requests r JOIN hostinger_payment_links h ON h.payment_request_id = r.id WHERE r.quotation_id = ? AND r.project_payment_id <=> ? AND r.status IN ('pending','assigned') FOR UPDATE",[q.id,data.stageId ?? null]);
  if (existing[0]) {
   await c.execute('UPDATE hostinger_payment_links SET expires_at = TIMESTAMPADD(HOUR,48,UTC_TIMESTAMP(6)) WHERE payment_request_id = ?',[existing[0].id]);
   return { requestId:existing[0].id,url:`${origin}/pay/${existing[0].token}`,emailQueued:false };
  }
  const id = randomUUID(), publicToken = randomBytes(24).toString('hex');
  await c.execute("INSERT INTO payment_requests (id,quotation_id,lead_id,project_id,project_payment_id,customer_name,customer_email,amount,method,purpose,status,requested_by,public_token,link_sent_at) VALUES (?,?,?,?,?,?,?,?,'online',?,'pending',?,?,UTC_TIMESTAMP(6))",[id,q.id,q.lead_id,projectId,data.stageId ?? null,q.customer_name,q.customer_email,value,data.stageId ? 'balance':'advance',actor.id,publicToken]);
  await c.execute('INSERT INTO hostinger_payment_links (payment_request_id,token,expires_at) VALUES (?,?,TIMESTAMPADD(HOUR,48,UTC_TIMESTAMP(6)))',[id,publicToken]);
  const url = `${origin}/pay/${publicToken}`;
  await event(c,actor,{ id,quotation_id:q.id,project_id:projectId,amount:value },'link_created');
  await queueLeadEmail(c,`payment:${id}:link`,q.customer_email,`Payment request — ${q.quote_number}`,`Hello ${q.customer_name},\n\nYour private payment page: ${url}\n\nPlease submit your payment details for Finance verification. This link is valid for 48 hours.\n\nInterior Home Expert`);
  return { requestId:id,url,emailQueued:Boolean(q.customer_email) };
 });
}
async function linked(c,token,lock = false,receipt = false) {
 capability.parse(token);
 const [rows] = await c.execute(`SELECT r.*,h.expires_at,h.submitted_at,q.status quote_status,q.superseded_at FROM hostinger_payment_links h JOIN payment_requests r ON r.id = h.payment_request_id JOIN quotations q ON q.id = r.quotation_id WHERE h.token = ? ${lock ? 'FOR UPDATE':''}`,[token]);
 const r = rows[0];
 if (!r || (!receipt && (r.superseded_at || !['approved','paid'].includes(r.quote_status) || (r.status !== 'confirmed' && new Date(r.expires_at).getTime() <= Date.now())))) throw new Error('payment-link-unavailable');
 return r;
}
export async function readPaymentLink(pool,input) {
 const { token } = z.object({ token:capability }).strict().parse(input), r = await linked(pool,token);
  const s = await readPaymentSettings(pool);
 return { amount:Number(r.amount),customerName:r.customer_name,status:r.status,customerNote:r.customer_note,hasProof:Boolean(r.submitted_at),upiId:s.upiId,qrUrl:s.qrUrl,instructions:s.instructions,financeNote:r.status === 'rejected' ? r.notes:null,projectName:null };
}
const proofSchema = z.object({ base64:z.string().max(14500000),contentType:z.enum(['image/jpeg','image/png','application/pdf']),fileName:z.string().max(191).optional() }).strict();
export async function submitPaymentProof(pool,input) {
 const data = z.object({ token:capability,method:z.enum(['online','cash']),note:z.string().trim().max(2000).nullable().optional(),proof:proofSchema.nullable().optional() }).strict().parse(input);
 if (data.method === 'online' && !data.proof) throw new Error('payment-proof-required');
 let bytes = null;
 if (data.proof) {
  const raw = data.proof.base64.replace(/^data:[^;]+;base64,/, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) throw new Error('invalid-payment-proof');
  bytes = Buffer.from(raw,'base64');
  const mime = data.proof.contentType;
  const valid = mime === 'application/pdf' ? bytes.subarray(0,5).toString() === '%PDF-' : mime === 'image/png' ? bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (!valid || bytes.length > 10*1024*1024) throw new Error('invalid-payment-proof');
 }
 return withTransaction(pool,async (c) => {
  const r = await linked(c,data.token,true);
  if (r.status === 'confirmed') throw new Error('payment-not-pending');
  if (r.submitted_at && ['pending','assigned'].includes(r.status)) return { status:r.status };
  if (!['pending','assigned','rejected'].includes(r.status)) throw new Error('payment-not-pending');
  if (bytes) await c.execute('INSERT INTO hostinger_payment_proofs (payment_request_id,file_name,mime,bytes) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE file_name = VALUES(file_name),mime = VALUES(mime),bytes = VALUES(bytes)',[r.id,data.proof.fileName ?? 'Payment proof',data.proof.contentType,bytes]);
  else await c.execute('DELETE FROM hostinger_payment_proofs WHERE payment_request_id = ?',[r.id]);
  await c.execute("UPDATE payment_requests SET method = ?,customer_note = ?,status = IF(assigned_to IS NULL,'pending','assigned'),notes = NULL,updated_at = UTC_TIMESTAMP(6) WHERE id = ?",[data.method,data.note ?? null,r.id]);
  await c.execute('UPDATE hostinger_payment_links SET submitted_at = UTC_TIMESTAMP(6) WHERE payment_request_id = ?',[r.id]);
  await event(c,null,r,'proof_submitted',data.note ?? null);
  const [team] = await c.execute("SELECT DISTINCT p.id FROM profiles p JOIN user_roles ur ON ur.user_id = p.id WHERE p.is_active = 1 AND (ur.role IN ('finance_head','finance_manager') OR p.id <=> ?)",[r.assigned_to]);
  for (const f of team) await c.execute("INSERT INTO notifications (id,user_id,title,body,link,is_read) VALUES (?,?,'Payment proof submitted',?,'/payments',0)",[randomUUID(),f.id,r.customer_name]);
  return { status:r.assigned_to ? 'assigned':'pending' };
 });
}
export async function readPaymentProof(pool,token,input) {
 const { requestId } = z.object({ requestId:uuid }).strict().parse(input);
 const actor = await actorFor(pool,token); await visibleRequest(pool,actor,requestId);
 const [rows] = await pool.execute('SELECT file_name,mime,bytes FROM hostinger_payment_proofs WHERE payment_request_id = ?',[requestId]);
 if (!rows[0]) throw new Error('payment-not-found');
 return { name:rows[0].file_name,mime:rows[0].mime,data:rows[0].bytes.toString('base64') };
}
export async function assignPayment(pool,token,input) {
 const { requestId,assignedTo } = z.object({ requestId:uuid,assignedTo:uuid.nullable() }).strict().parse(input);
 return withTransaction(pool,async (c) => {
  const actor = await financeActor(c,token), r = await visibleRequest(c,actor,requestId,true);
  if (!['pending','assigned'].includes(r.status)) throw new Error('payment-not-pending');
  const leader = actor.roles.some((v) => leaders.includes(v));
  if (!leader && r.assigned_to !== actor.id) throw new Error('permission-denied');
  if (assignedTo) {
   const [targets] = await c.execute("SELECT p.id,p.manager_id FROM profiles p WHERE p.id = ? AND p.is_active = 1 AND EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = p.id AND ur.role IN ('finance_head','finance_manager','finance_executive'))",[assignedTo]);
   if (!targets[0] || (!leader && targets[0].manager_id !== actor.id && assignedTo !== actor.id)) throw new Error('permission-denied');
  } else if (!leader) throw new Error('permission-denied');
  await c.execute("UPDATE payment_requests SET assigned_to = ?,status = ?,updated_at = UTC_TIMESTAMP(6) WHERE id = ?",[assignedTo,assignedTo ? 'assigned':'pending',r.id]);
  await event(c,actor,r,'assigned'); return { ok:true };
 });
}
async function initializeDesign(c,actor,q,reference) {
 const [existing] = await c.execute('SELECT id FROM projects WHERE quotation_id = ? FOR UPDATE',[q.id]);
 if (existing[0]) { if (q.status !== 'paid') throw new Error('payment-recovery-required'); return existing[0].id; }
 if (q.status !== 'approved' || q.superseded_at || q.project_id) throw new Error('approved-quotation-required');
 const stages = remainingStages(q);
 const [departments] = await c.execute("SELECT d.id,CASE WHEN p.is_active = 1 THEN d.head_id ELSE NULL END head_id FROM departments d LEFT JOIN profiles p ON p.id = d.head_id WHERE LOWER(d.name) = 'design' OR d.id = ? ORDER BY (LOWER(d.name) = 'design') DESC,d.id LIMIT 1 FOR UPDATE",[q.assigned_department_id]);
 const d = departments[0], id = randomUUID();
 // Preserve an existing customer identity only; portal identity provisioning is a later migration slice.
 const [customers] = await c.execute("SELECT p.id FROM profiles p WHERE LOWER(TRIM(p.email)) = LOWER(TRIM(?)) AND p.is_active = 1 AND EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = p.id AND ur.role = 'customer') AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = p.id AND ur.role <> 'customer') ORDER BY p.id LIMIT 1",[q.customer_email]);
 await c.execute("INSERT INTO projects (id,name,lead_id,quotation_id,customer_name,customer_email,customer_user_id,department_id,owner_id,services,total_amount,advance_paid,status,notify_customer) VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'in_progress',1)",[id,q.customer_name,q.lead_id,q.id,q.customer_name,q.customer_email,customers[0]?.id ?? null,d?.id ?? null,d?.head_id ?? null,typeof q.items === 'string' ? q.items:JSON.stringify(q.items),q.total_amount,q.advance_amount]);
 for (const s of stages) await c.execute("INSERT INTO project_payments (id,project_id,stage,amount,status,notes) VALUES (?,?,?,?,'pending','Auto-created from quotation payment terms')",[randomUUID(),id,s.stage,s.amount]);
 await c.execute('INSERT INTO project_assignments (id,project_id,to_department_id,to_owner_id,actor_id,note) VALUES (?,?,?,?,?,?)',[randomUUID(),id,d?.id ?? null,d?.head_id ?? null,actor.id,'Design advance confirmed']);
 await c.execute("UPDATE quotations SET status = 'paid',project_id = ?,paid_at = UTC_TIMESTAMP(6),payment_reference = ?,updated_at = UTC_TIMESTAMP(6) WHERE id = ?",[id,reference,q.id]);
 await c.execute("UPDATE leads SET status = 'qualified',updated_at = UTC_TIMESTAMP(6) WHERE id = ?",[q.lead_id]);
 return id;
}
export async function decidePayment(pool,token,input,origin) {
 const data = z.object({ requestId:uuid,decision:z.enum(['confirm','reject']),notes:z.string().trim().max(2000).nullable().optional() }).strict().parse(input);
 if (data.decision === 'reject' && !data.notes) throw new Error('payment-rejection-note-required');
 return withTransaction(pool,async (c) => {
  const actor = await financeActor(c,token);
  const [lookup] = await c.execute('SELECT lead_id,quotation_id FROM payment_requests WHERE id = ?',[data.requestId]);
  if (!lookup[0]) throw new Error('payment-not-found');
  await c.execute('SELECT id FROM leads WHERE id = ? FOR UPDATE',[lookup[0].lead_id]);
  const [quotes] = await c.execute('SELECT * FROM quotations WHERE id = ? FOR UPDATE',[lookup[0].quotation_id]);
  const q = quotes[0]; if (!q) throw new Error('quotation-not-found');
  const r = await visibleRequest(c,actor,data.requestId,true);
  if (!mayConfirm(actor,r.assigned_to)) throw new Error('permission-denied');
  if (r.status === 'confirmed' && data.decision === 'confirm') return { status:'confirmed',projectId:r.project_id,alreadyPaid:true };
  if (!['pending','assigned'].includes(r.status)) throw new Error('payment-not-pending');
  const [links] = await c.execute('SELECT submitted_at,token FROM hostinger_payment_links WHERE payment_request_id = ? FOR UPDATE',[r.id]);
  if (!links[0]?.submitted_at) throw new Error('payment-proof-required');
  if (data.decision === 'reject') {
   await c.execute("UPDATE payment_requests SET status = 'rejected',notes = ?,updated_at = UTC_TIMESTAMP(6) WHERE id = ?",[data.notes,r.id]);
   await event(c,actor,r,'rejected',data.notes);
   return { status:'rejected' };
  }
  if (q.superseded_at) throw new Error('approved-quotation-required');
  if (r.purpose !== 'balance' && q.status !== 'approved') throw new Error('approved-quotation-required');
  const reference = `${r.method.toUpperCase()}-${r.id.slice(0,8).toUpperCase()}`;
  let projectId;
  if (q.purpose === 'Execution') projectId = (await confirmExecutionInTransaction(c,actor,r.id,data.notes ?? null)).projectId;
  else if (r.purpose === 'balance') {
   const [stages] = await c.execute('SELECT pp.amount,pp.status FROM project_payments pp JOIN projects p ON p.id = pp.project_id WHERE pp.id = ? AND pp.project_id = ? AND p.quotation_id = ? FOR UPDATE',[r.project_payment_id,r.project_id,q.id]);
   if (!stages[0] || stages[0].status !== 'pending' || !amount(stages[0].amount).eq(amount(r.amount))) throw new Error('stage-settled-or-mismatch');
   await c.execute("UPDATE project_payments SET status = 'paid',paid_at = UTC_TIMESTAMP(6),recorded_by = ?,reference = ?,updated_at = UTC_TIMESTAMP(6) WHERE id = ?",[actor.id,reference,r.project_payment_id]);
   projectId = r.project_id;
  } else {
   if (!amount(q.advance_amount).eq(amount(r.amount))) throw new Error('payment-amount-invalid');
   projectId = await initializeDesign(c,actor,q,reference);
  }
  await c.execute("UPDATE payment_requests SET status = 'confirmed',notes = ?,confirmed_by = ?,confirmed_at = UTC_TIMESTAMP(6),project_id = ?,updated_at = UTC_TIMESTAMP(6) WHERE id = ?",[data.notes ?? null,actor.id,projectId,r.id]);
  const customerAccess = await ensureCustomer(c,projectId,origin);
  await c.execute('UPDATE payment_events SET project_id = ? WHERE quotation_id = ? AND payment_request_id = ?',[projectId,q.id,r.id]);
  await event(c,actor,{ ...r,project_id:projectId },'confirmed',data.notes ?? null);
  const now = new Date(), y = now.getUTCFullYear()-(now.getUTCMonth()<3 ? 1:0), fy = `${y}-${String(y+1).slice(-2)}`;
  await c.execute('INSERT IGNORE INTO receipt_counters (fy,last_seq) VALUES (?,0)',[fy]);
  const [counter] = await c.execute('SELECT last_seq FROM receipt_counters WHERE fy = ? FOR UPDATE',[fy]);
  const seq = amount(String(counter[0].last_seq)).plus(1).toFixed(0);
  await c.execute('UPDATE receipt_counters SET last_seq = ?,updated_at = UTC_TIMESTAMP(6) WHERE fy = ?',[seq,fy]);
  await c.execute('INSERT INTO receipts (id,fy,seq,receipt_no,payment_request_id,issued_at) VALUES (?,?,?,?,?,UTC_TIMESTAMP(6))',[randomUUID(),fy,seq,`IHE/${fy}/${seq.padStart(5,'0')}`,r.id]);
  await queueLeadEmail(c,`payment:${r.id}:confirmed`,r.customer_email,'Payment confirmed — Interior Home Expert',`Hello ${r.customer_name},\n\nYour payment of INR ${amount(r.amount).toFixed(2)} has been confirmed.\nReceipt: ${origin}/receipt/${links[0].token}\n\nInterior Home Expert`);
  return { status:'confirmed',projectId,alreadyPaid:false,customerAccess };
 });
}
export async function readReceipt(pool,input) {
 const { token } = z.object({ token:capability }).strict().parse(input), r = await linked(pool,token,false,true);
 if (r.status !== 'confirmed') throw new Error('payment-not-confirmed');
 const [receipts] = await pool.execute('SELECT receipt_no,issued_at FROM receipts WHERE payment_request_id = ?',[r.id]);
 if (!receipts[0]) throw new Error('payment-not-confirmed');
 const [quotes] = await pool.execute('SELECT quote_number,gst_enabled,tax_percent FROM quotations WHERE id = ?',[r.quotation_id]);
 const [settings] = await pool.execute("SELECT value FROM app_settings WHERE `key` = 'company_billing'");
 const q = quotes[0], billing = parseJson(settings[0]?.value ?? '{}'), n = amount(r.amount), pct = q.gst_enabled ? amount(String(q.tax_percent ?? '18')):amount('0'), taxable = n.div(pct.div(100).plus(1)).toDecimalPlaces(2);
 return { receipt_no:receipts[0].receipt_no,issued_on:new Date(receipts[0].issued_at).toISOString(),paid_on:new Date(r.confirmed_at).toISOString(),customer_name:r.customer_name,customer_email:r.customer_email,purpose:r.purpose,method:r.method,amount:n.toNumber(),taxable_amount:taxable.toNumber(),gst_amount:n.minus(taxable).toNumber(),gst_percent:pct.toNumber(),gst_enabled:Boolean(q.gst_enabled),quote_number:q.quote_number,project_name:null,company:{ name:typeof billing.company_name === 'string' ? billing.company_name:'Interior Home Expert',...Object.fromEntries(['address','phone','website','gstin'].map((k) => [k,typeof billing[k] === 'string' ? billing[k]:null])) } };
}