import { randomUUID, randomBytes } from 'node:crypto';
import Decimal from 'decimal.js';
import { z } from 'zod';
import { leadActor, accessible } from './leads.mjs';
import { withTransaction } from './transaction.mjs';
import { queueLeadEmail } from './lead-email.mjs';
import { deliverablesForItems } from '../../../src/lib/service-deliverables.ts';

const tokenSchema = z.string().regex(/^[a-f0-9]{48}$/);
const publicColumns = ['quote_number','customer_name','customer_email','items','total_amount','subtotal','advance_amount','advance_label','balance_label','notes','purpose','special_requirements','version','sent_at','created_at','valid_until','status','gst_enabled','gst_amount','tax_percent','discount_amount','discount_percent','payment_schedule'];
const jsonValue = (v) => typeof v === 'string' ? JSON.parse(v) : v;
function publicRow(q) {
 const result = Object.fromEntries(publicColumns.map((k) => [k, q[k] instanceof Date ? q[k].toISOString() : q[k] ?? null]));
 result.items = (jsonValue(q.items) ?? []).map((i) => Object.fromEntries(['name','amount','quantity','rate','unit','description'].filter((k) => i[k] !== undefined).map((k) => [k,i[k]])));
 result.payment_schedule = (jsonValue(q.payment_schedule) ?? []).map((p) => ({ stage:p.stage,amount:Number(p.amount) }));
 for (const k of ['total_amount','subtotal','advance_amount','gst_amount','tax_percent','discount_amount','discount_percent']) result[k] = Number(result[k]);
 result.gst_enabled = Boolean(q.gst_enabled);
 return result;
}
// Deliverables come from the raw items (service_id + ticked add-ons) and the services table,
// using the same resolver as the quotation form, so the customer sees what Sales saw.
export async function quotationDeliverables(c,rawItems,options = {}) {
 const items = (jsonValue(rawItems) ?? []).map((i) => ({ service_id:i.service_id ?? null,name:i.name ?? '' }));
 const ids = [...new Set(items.map((i) => i.service_id).filter(Boolean))];
 const [svc] = ids.length ? await c.query('SELECT id,name FROM services WHERE id IN (?)',[ids]) : [[]];
 let selectedService = options.serviceName ?? null;
 // Older interior/drawing quotations saved only their ticked rows. Their lead
 // retains the service selected at authoring time, without guessing from row names.
 if (!selectedService && options.leadId) {
  const [leads] = await c.execute('SELECT requirement FROM leads WHERE id = ?',[options.leadId]);
  selectedService = leads[0]?.requirement ?? null;
 }
 const [rows] = await c.execute("SELECT value FROM app_settings WHERE `key` = 'service_deliverables'");
 const raw = rows[0] ? jsonValue(rows[0].value) : null;
 const overrides = {};
 for (const [k,v] of Object.entries(raw ?? {})) if (Array.isArray(v)) overrides[k] = v.filter((x) => typeof x === 'string').slice(0,40);
 return deliverablesForItems(items,Object.fromEntries(svc.map((r) => [r.id,r.name])),overrides,selectedService);
}
async function publicQuote(c, token, lock = false) {
 tokenSchema.parse(token);
 const [rows] = await c.execute(`SELECT * FROM quotations WHERE public_token = ? ${lock ? 'FOR UPDATE' : ''}`, [token]);
 const q = rows[0];
 if (!q || !['sent','approved','denied','paid'].includes(q.status) || q.superseded_at || (q.status !== 'paid' && (!q.valid_until || new Date(q.valid_until).getTime() <= Date.now()))) throw new Error('quotation-link-unavailable');
 return q;
}
async function record(c, q, status, actorId, label, note) {
 await c.execute('INSERT INTO quotation_status_history (id,quotation_id,status,actor_id,actor_label,note) VALUES (?,?,?,?,?,?)', [randomUUID(),q.id,status,actorId,label,note]);
}
export async function sendQuotation(pool, token, input, origin) {
 const { quotationId } = z.object({ quotationId:z.string().uuid() }).strict().parse(input);
 return withTransaction(pool, async (c) => {
  const actor = await leadActor(c,token);
  // Lead lock serializes all sends/revisions in the same chain before quote locks.
  const [lookup] = await c.execute('SELECT lead_id FROM quotations WHERE id = ?', [quotationId]);
  if (!lookup[0]) throw new Error('quotation-not-found');
  const lead = await accessible(c,actor,lookup[0].lead_id,true);
  const [rows] = await c.execute('SELECT * FROM quotations WHERE id = ? FOR UPDATE',[quotationId]);
  const q = rows[0];
  if (!q || q.superseded_at) throw new Error('quotation-not-revisable');
  if (q.status === 'sent') return { status:'sent',url:`${origin}/q/${q.public_token}`,emailQueued:true };
  if (q.status !== 'draft' || ['lost','qualified','cancelled'].includes(lead.status)) throw new Error('quotation-not-revisable');
  const [reviews] = await c.execute('SELECT * FROM hostinger_quotation_reviews WHERE quotation_id = ? FOR UPDATE',[q.id]);
  const r = reviews[0];
  const pct = new Decimal(q.discount_percent).plus(new Decimal(q.discount_amount).div(new Decimal(q.subtotal).isZero() ? 1 : q.subtotal).mul(100));
  const [roles] = r ? await c.execute('SELECT role FROM user_roles WHERE user_id = ?',[r.requested_by]) : [[]];
  const threshold = roles.some((v) => ['super_admin','sales_head'].includes(v.role)) ? 10 : 5;
  if (!r || !['approved','ready'].includes(r.status) || pct.gt(10) || ((!q.gst_enabled || pct.gt(threshold)) && r.status !== 'approved')) throw new Error('quotation-review-required');
  if (!q.customer_email || !z.string().email().max(191).safeParse(q.customer_email).success) throw new Error('quotation-customer-email-required');
  const root = q.root_quotation_id ?? q.id;
  const [siblings] = await c.execute('SELECT id,status,version FROM quotations WHERE id = ? OR root_quotation_id = ? FOR UPDATE',[root,root]);
  if (siblings.some((v) => v.status === 'paid' || (Number(v.version) > Number(q.version) && ['sent','approved'].includes(v.status)))) throw new Error('quotation-not-revisable');
  const publicToken = randomBytes(24).toString('hex'), now = new Date(), expiry = new Date(now.getTime()+48*60*60*1000).toISOString();
  await c.execute("UPDATE quotations SET superseded_at = UTC_TIMESTAMP(6) WHERE (id = ? OR root_quotation_id = ?) AND id <> ? AND status <> 'paid'",[root,root,q.id]);
  await c.execute("UPDATE quotations SET status = 'sent',public_token = ?,sent_at = ?,valid_until = ?,updated_at = UTC_TIMESTAMP(6) WHERE id = ?",[publicToken,now,expiry,q.id]);
  await c.execute("UPDATE leads SET status = 'interested',updated_at = UTC_TIMESTAMP(6) WHERE id = ?",[lead.id]);
  const url = `${origin}/q/${publicToken}`;
 const deliverables = await quotationDeliverables(c,q.items,{ serviceName:q.purpose,leadId:q.lead_id });
 const deliverableText = deliverables.length ? `\n\nDeliverables included:\n${deliverables.map((d) => `• ${d}`).join('\n')}` : '';
  await queueLeadEmail(c,`quotation:${q.id}:sent`,q.customer_email,`Your quotation — ${q.quote_number}`,`Hello ${q.customer_name},\n\nYour Interior Home Expert quotation is ready:\n${url}\n\n${deliverableText.trimStart() ? deliverableText.slice(2) + '\n\n' : ''}Please review it within 48 hours. You can approve it or request changes using this private link.\n\nInterior Home Expert`);
  await record(c,q,'sent',actor.id,'Employee','Customer quotation queued for email');
  await c.execute("INSERT INTO audit_logs (id,actor_id,entity_type,entity_id,entity_label,action) VALUES (?,?,'quotation',?,?,'sent')",[randomUUID(),actor.id,q.id,q.quote_number]);
  return { status:'sent',url,emailQueued:true };
 });
}
export async function readPublicQuotation(pool, input) {
 const { token } = z.object({ token:tokenSchema }).strict().parse(input);
 return publicRow(await publicQuote(pool,token));
}
// Customer approval opens the advance payment request for Finance in the same
// transaction and notifies every active Finance user, so Finance never waits on Sales.
async function openAdvanceRequest(c,q,owner,origin) {
 if (!(new Decimal(q.advance_amount ?? 0).gt(0))) return;
 const [existing] = await c.execute("SELECT id FROM payment_requests WHERE quotation_id = ? AND project_payment_id IS NULL AND status IN ('pending','assigned','submitted','confirmed') FOR UPDATE",[q.id]);
 if (existing[0]) return;
 const id = randomUUID(), publicToken = randomBytes(24).toString('hex');
 await c.execute("INSERT INTO payment_requests (id,quotation_id,lead_id,project_id,project_payment_id,customer_name,customer_email,amount,method,purpose,status,requested_by,public_token,link_sent_at) VALUES (?,?,?,?,NULL,?,?,?,'online','advance','pending',?,?,UTC_TIMESTAMP(6))",[id,q.id,q.lead_id,q.project_id ?? null,q.customer_name,q.customer_email,q.advance_amount,owner ?? q.created_by ?? null,publicToken]);
 await c.execute('INSERT INTO hostinger_payment_links (payment_request_id,token,expires_at) VALUES (?,?,TIMESTAMPADD(HOUR,48,UTC_TIMESTAMP(6)))',[id,publicToken]);
 const [team] = await c.execute("SELECT DISTINCT p.id FROM profiles p JOIN user_roles ur ON ur.user_id = p.id WHERE p.is_active = 1 AND ur.role IN ('finance_head','finance_manager','finance_executive')");
 for (const f of team) await c.execute("INSERT INTO notifications (id,user_id,title,body,link,is_read) VALUES (?,?,'Advance payment request',?,'/payments',0)",[randomUUID(),f.id,`${q.quote_number} · ${q.customer_name}`]);
 if (origin) await queueLeadEmail(c,`payment:${id}:link`,q.customer_email,`Payment request — ${q.quote_number}`,`Hello ${q.customer_name},\n\nThank you for approving your quotation. Your private payment page: ${origin}/pay/${publicToken}\n\nPlease submit your payment details for Finance verification. This link is valid for 48 hours.\n\nInterior Home Expert`);
}
export async function respondPublicQuotation(pool, input, origin = null) {
 const { token,decision,remark } = z.object({ token:tokenSchema,decision:z.enum(['approve','deny']),remark:z.string().trim().max(2000).nullable().optional() }).strict().parse(input);
 if (decision === 'deny' && !remark) throw new Error('quotation-feedback-required');
 return withTransaction(pool,async (c) => {
  const q = await publicQuote(c,token,true), status = decision === 'approve' ? 'approved':'denied';
  if (q.status === status) return { status };
  if (q.status !== 'sent') throw new Error('quotation-decision-recorded');
  await c.execute('UPDATE quotations SET status = ?,customer_remark = ?,decided_at = UTC_TIMESTAMP(6),updated_at = UTC_TIMESTAMP(6) WHERE id = ?',[status,remark ?? null,q.id]);
  await record(c,q,status,null,'Customer',remark ?? null);
  const [owners] = await c.execute('SELECT assigned_to,user_id FROM leads WHERE id = ?',[q.lead_id]);
  const owner = owners[0]?.assigned_to ?? owners[0]?.user_id;
  if (owner) await c.execute("INSERT INTO notifications (id,user_id,title,body,link,is_read) VALUES (?,?,?,?,'/quotations',0)",[randomUUID(),owner,status === 'approved' ? 'Customer approved quotation':'Customer requested quotation changes',q.quote_number]);
  if (status === 'approved') await openAdvanceRequest(c,q,owner,origin);
  return { status };
 });
}
const strings = (v) => Array.isArray(v) ? v.filter((s) => typeof s === 'string').slice(0,40) : [];

export async function publicQuotationDocument(pool,input) {
 const { token } = z.object({ token:tokenSchema }).strict().parse(input);
 const raw = await publicQuote(pool,token);
 const quotation = publicRow(raw);
 const [rows] = await pool.execute("SELECT `key`,value FROM app_settings WHERE `key` IN ('company_billing','quotation_terms','service_terms','service_deliverables')");
 const values = Object.fromEntries(rows.map((r) => [r.key,jsonValue(r.value)]));
 const billing = Object.fromEntries(['company_name','account_name','bank_name','account_number','ifsc','gstin','address','phone','website'].map((k) => [k,typeof values.company_billing?.[k] === 'string' ? values.company_billing[k] : null]));
 const terms = [...new Set([...strings(values.quotation_terms?.terms),...quotation.items.flatMap((i) => strings(values.service_terms?.[i.name]))])];
 const deliverables = await quotationDeliverables(pool,raw.items,{ serviceName:raw.purpose,leadId:raw.lead_id });
 return { quotation,billing,terms,deliverables,upiId:null };
}