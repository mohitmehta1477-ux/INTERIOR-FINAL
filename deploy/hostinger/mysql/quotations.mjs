import { randomUUID, randomBytes } from 'node:crypto';
import Decimal from 'decimal.js';
import { z } from 'zod';
import { leadActor, accessible, scope, visibility } from './leads.mjs';
import { withTransaction } from './transaction.mjs';
import { DEFAULT_RATE_PER_SQFT } from '../../../src/lib/crm/types.ts';
const uuid = z.string().uuid();
const money = z.number().finite().min(0).max(1e12);
const nullableText = z.string().trim().max(4000).nullable().optional();
const item = z.object({ service_id: uuid.nullable(), name: z.string().trim().min(1).max(160), amount: money, rate: money.optional(), quantity: money.optional(), description: z.string().max(600).nullable().optional(), unit: z.string().max(30).optional(), kind: z.enum(['service','manual']).optional() }).strict();
export const quotationInput = z.object({ leadId: uuid, items: z.array(item).min(1).max(60), advanceAmount: money, advancePercent: z.number().min(0).max(100).nullable().optional(), advanceLabel: nullableText, balanceLabel: nullableText, notes: nullableText, purpose: nullableText, specialRequirements: nullableText, areaSqft: money.nullable().optional(), ratePerSqft: money.optional(), apons: money.optional(), mrp: money.optional(), discountPercent: z.number().min(0).max(10).optional(), discountAmount: money.optional(), gstEnabled: z.boolean().default(true), gstReason: nullableText, validUntil: z.string().nullable().optional(), mode: z.literal('draft'), reviseOf: uuid.nullable().optional(), revisionNote: z.string().trim().max(500).nullable().optional(), paymentType: z.enum(['total','parts']), partsCount: z.number().int().min(1).max(12), paymentSchedule: z.array(z.object({ stage: z.string().trim().min(1).max(160), amount: money }).strict()).min(1).max(12) }).strict();
export function quotationMoney(data) {
 const subtotal = data.items.reduce((n,i) => n.plus(i.amount), new Decimal(data.apons ?? 0));
 const discount = subtotal.mul(data.discountPercent ?? 0).div(100).plus(data.discountAmount ?? 0);
 if (discount.gt(subtotal.mul('0.1'))) throw new Error('quotation-discount-limit');
 const taxable = subtotal.minus(discount), gst = data.gstEnabled ? taxable.mul('0.18') : new Decimal(0);
 const total = taxable.plus(gst).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
 const scheduleTotal = data.paymentSchedule.reduce((n,p) => n.plus(p.amount),new Decimal(0));
 if (!scheduleTotal.eq(total) || data.partsCount !== data.paymentSchedule.length || !new Decimal(data.advanceAmount).eq(data.paymentSchedule[0].amount) || data.advanceAmount > total.toNumber() || total.lte(0)) throw new Error('quotation-schedule-mismatch');
 if (data.paymentType === 'total' && data.partsCount !== 1) throw new Error('quotation-schedule-mismatch');
 return { subtotal: subtotal.toFixed(2), gst: gst.toDecimalPlaces(0,Decimal.ROUND_HALF_UP).toFixed(2), total: total.toFixed(2), discountPct: subtotal.gt(0) ? discount.div(subtotal).mul(100).toNumber() : 0 };
}
const columns = ['id','lead_id','created_by','quote_number','customer_name','customer_email','items','total_amount','advance_amount','notes','status','assigned_department_id','public_token','customer_remark','payment_reference','version','root_quotation_id','revision_note','area_sqft','rate_per_sqft','apons','mrp','discount_percent','discount_amount','gst_enabled','gst_amount','subtotal','superseded_at','sent_at','decided_at','paid_at','created_at','valid_until','payment_schedule','payment_type','parts_count','purpose','special_requirements'];
const numeric = new Set(['total_amount','advance_amount','area_sqft','rate_per_sqft','apons','mrp','discount_percent','discount_amount','gst_amount','subtotal']);
function quotationRow(row) {
 const result = {};
 for (const key of columns) {
  const v = row[key]; result[key] = v instanceof Date ? v.toISOString() : numeric.has(key) && v != null ? Number(v) : ['items','payment_schedule'].includes(key) ? typeof v === 'string' ? JSON.parse(v) : v : key === 'gst_enabled' ? Boolean(v) : v ?? null;
 }
 // Drafts/reviews have no customer-shareable capability.
 if (result.status === 'draft') result.public_token = '';
 result.review_status = row.review_status ?? null; result.gst_required = Boolean(row.gst_required); result.discount_required = Boolean(row.discount_required);
 return result;
}
async function history(c, actor, q, note) {
 await c.execute('INSERT INTO quotation_status_history (id,quotation_id,status,actor_id,actor_label,note) VALUES (?, ?, ?, ?, ?, ?)', [randomUUID(),q.id,'draft',actor.id,'Employee',note]);
 await c.execute("INSERT INTO audit_logs (id,actor_id,entity_type,entity_id,entity_label,action) VALUES (?, ?, 'quotation', ?, ?, ?)", [randomUUID(),actor.id,q.id,q.quote_number,note]);
}
export async function listServices(pool, token) {
 await leadActor(pool, token);
 const [rows] = await pool.execute('SELECT id,name,department_id,default_amount,is_active FROM services ORDER BY name,id');
 return rows.map((r) => ({ ...r, default_amount: Number(r.default_amount), is_active: Boolean(r.is_active) }));
}
export async function quotationSettings(pool, token) {
 await leadActor(pool, token);
 const [rows] = await pool.execute("SELECT `key`,value FROM app_settings WHERE `key` IN ('quotation_pricing','service_deliverables')");
 const values = Object.fromEntries(rows.map((r) => [r.key, typeof r.value === 'string' ? JSON.parse(r.value) : r.value]));
 const serviceDeliverables = {};
 for (const [k,v] of Object.entries(values.service_deliverables ?? {})) if (Array.isArray(v)) serviceDeliverables[k] = v.filter((x) => typeof x === 'string').slice(0,40);
 return { ratePerSqft: Number(values.quotation_pricing?.rate_per_sqft) || DEFAULT_RATE_PER_SQFT, serviceDeliverables };
}
export async function listQuotations(pool, token) {
 const actor = await leadActor(pool,token), filter = visibility(await scope(pool,actor));
 const [rows] = await pool.execute(`SELECT ${columns.map((k) => 'q.'+k).join(',')},r.status review_status,r.gst_required,r.discount_required FROM quotations q JOIN leads l ON l.id = q.lead_id LEFT JOIN hostinger_quotation_reviews r ON r.quotation_id = q.id WHERE ${filter.sql} ORDER BY q.created_at DESC,q.id`, filter.params);
 return rows.map(quotationRow);
}
export async function saveQuotationDraft(pool, token, input) {
 const data = quotationInput.parse(input);
 if (!data.reviseOf && ((data.discountPercent ?? 0) > 0 || (data.discountAmount ?? 0) > 0)) throw new Error('quotation-original-discount');
 if (data.reviseOf && !data.revisionNote) throw new Error('quotation-revision-note');
 const totals = quotationMoney(data);
 return withTransaction(pool,async (c) => {
  const actor = await leadActor(c,token), lead = await accessible(c,actor,data.leadId,true);
  if (['lost','qualified','cancelled'].includes(lead.status)) throw new Error('lead-frozen');
  const id = randomUUID(), now = new Date(), expiry = new Date(now.getTime()+48*60*60*1000).toISOString();
  let rootId = id, version = 1;
  if (data.reviseOf) {
   const [previous] = await c.execute('SELECT id,lead_id,root_quotation_id,status FROM quotations WHERE id = ? FOR UPDATE',[data.reviseOf]);
   if (!previous[0] || previous[0].lead_id !== lead.id || previous[0].status === 'paid') throw new Error('quotation-not-revisable');
   rootId = previous[0].root_quotation_id ?? previous[0].id;
   const [siblings] = await c.execute('SELECT version FROM quotations WHERE id = ? OR root_quotation_id = ? ORDER BY version DESC FOR UPDATE',[rootId,rootId]);
   version = Number(siblings[0]?.version ?? 1)+1;
  }
  let department = null;
  for (const selected of data.items.filter((i) => i.service_id)) {
   const [services] = await c.execute('SELECT id,department_id FROM services WHERE id = ? AND is_active = 1',[selected.service_id]);
   if (!services[0]) throw new Error('quotation-service-unavailable');
   department ??= services[0].department_id;
  }
  const name = lead.name.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,14) || 'QT';
  const values = { id,lead_id:lead.id,created_by:actor.id,quote_number:`QT-${now.toISOString().slice(0,10).replaceAll('-','')}-${name}-${id.slice(0,6).toUpperCase()}`,customer_name:lead.name,customer_email:lead.email,items:JSON.stringify(data.items),total_amount:totals.total,subtotal:totals.subtotal,advance_amount:data.advanceAmount,advance_percent:data.advancePercent ?? null,advance_label:data.advanceLabel ?? 'Advance to start work',balance_label:data.balanceLabel ?? 'Balance on completion',notes:data.notes ?? null,purpose:data.purpose ?? null,special_requirements:data.specialRequirements ?? null,status:'draft',assigned_department_id:department,public_token:randomBytes(24).toString('hex'),version,root_quotation_id:rootId,revision_note:data.revisionNote ?? null,area_sqft:data.areaSqft ?? lead.area_sqft ?? null,rate_per_sqft:data.ratePerSqft ?? DEFAULT_RATE_PER_SQFT,apons:data.apons ?? 0,mrp:data.mrp ?? 0,discount_percent:data.discountPercent ?? 0,discount_amount:data.discountAmount ?? 0,gst_enabled:data.gstEnabled ? 1 : 0,gst_amount:totals.gst,sent_at:now,tax_percent:data.gstEnabled ? 18 : 0,valid_until:expiry,payment_type:data.paymentType,parts_count:data.partsCount,payment_schedule:JSON.stringify(data.paymentSchedule) };
  const keys = Object.keys(values);
  await c.execute(`INSERT INTO quotations (${keys.map((k) => '`'+k+'`').join(',')}) VALUES (${keys.map(() => '?').join(',')})`,keys.map((k) => values[k]));
  await history(c,actor,values,'draft_created');
  return quotationRow(values);
 });
}
export async function requestQuotationReview(pool,token,input) {
 const { quotationId } = z.object({ quotationId: uuid }).strict().parse(input);
 return withTransaction(pool,async (c) => {
  const actor = await leadActor(c,token);
  const [quotes] = await c.execute('SELECT * FROM quotations WHERE id = ? FOR UPDATE',[quotationId]);
  const q = quotes[0]; if (!q) throw new Error('quotation-not-found');
  await accessible(c,actor,q.lead_id,true);
  if (q.status !== 'draft' || q.superseded_at) throw new Error('quotation-not-revisable');
  const pct = new Decimal(q.discount_percent).plus(new Decimal(q.discount_amount).div(new Decimal(q.subtotal).isZero() ? 1 : q.subtotal).mul(100)).toNumber();
  const gstRequired = !q.gst_enabled, discountRequired = pct > (actor.roles.some((r) => ['sales_head','super_admin'].includes(r)) ? 10 : 5);
  const [people] = await c.execute('SELECT manager_id,department_id FROM profiles WHERE id = ?',[actor.id]);
  let reviewerId = null;
  if (gstRequired || discountRequired) {
   const [reviewers] = await c.execute("SELECT p.id FROM profiles p WHERE p.is_active = 1 AND p.id <> ? AND EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = p.id AND ur.role IN ('sales_head','super_admin')) AND (p.id = ? OR EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = p.id AND ur.role = 'super_admin')) ORDER BY (p.id = ?) DESC,p.id LIMIT 1",[actor.id,people[0]?.manager_id ?? null,people[0]?.manager_id ?? null]);
   reviewerId = reviewers[0]?.id; if (!reviewerId) throw new Error('quotation-reviewer-missing');
  }
  const [existing] = await c.execute('SELECT status FROM hostinger_quotation_reviews WHERE quotation_id = ? FOR UPDATE',[q.id]);
  if (existing[0] && ['pending','approved','ready'].includes(existing[0].status)) return { status:existing[0].status };
  const status = reviewerId ? 'pending' : 'ready';
  await c.execute('INSERT INTO hostinger_quotation_reviews (quotation_id,requested_by,reviewer_id,status,gst_required,discount_required) VALUES (?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE requested_by = VALUES(requested_by),reviewer_id = VALUES(reviewer_id),status = VALUES(status),gst_required = VALUES(gst_required),discount_required = VALUES(discount_required),reviewed_by = NULL, reviewed_at = NULL,updated_at = UTC_TIMESTAMP(6)',[q.id,actor.id,reviewerId,status,gstRequired ? 1:0,discountRequired ? 1:0]);
  // Ask every active Sales Head / Super Admin, not only the stamped reviewer, so the request cannot stall.
  const [approvers] = await c.execute("SELECT DISTINCT p.id FROM profiles p JOIN user_roles ur ON ur.user_id = p.id WHERE p.is_active = 1 AND p.id <> ? AND ur.role IN ('sales_head','super_admin')",[actor.id]);
  for (const h of approvers) await c.execute("INSERT INTO notifications (id,user_id,title,body,link,is_read) VALUES (?, ?, 'Quotation approval requested', ?, '/quotations', 0)",[randomUUID(),h.id,q.quote_number]);
  await history(c,actor,q,'review_requested');
  return { status };
 });
}
export async function decideQuotationReview(pool,token,input) {
 const { quotationId,decision,note } = z.object({ quotationId:uuid,decision:z.enum(['approve','reject']),note:z.string().trim().max(500).nullable().optional() }).strict().parse(input);
 return withTransaction(pool,async (c) => {
  const actor = await leadActor(c,token);
  const [quotes] = await c.execute('SELECT * FROM quotations WHERE id = ? FOR UPDATE',[quotationId]);
  const q = quotes[0]; if (!q || q.status !== 'draft') throw new Error('quotation-not-revisable');
  await accessible(c,actor,q.lead_id,true);
  const [reviews] = await c.execute('SELECT * FROM hostinger_quotation_reviews WHERE quotation_id = ? FOR UPDATE',[quotationId]);
  const review = reviews[0];
  // Any active Sales Head or Super Admin may decide; reviewer_id only records who was asked first.
  if (!review || review.status !== 'pending' || review.requested_by === actor.id || !(actor.roles.includes('super_admin') || actor.roles.includes('sales_head'))) throw new Error('permission-denied');
  await c.execute('UPDATE hostinger_quotation_reviews SET status = ?,reviewed_by = ?,reviewed_at = UTC_TIMESTAMP(6),note = ?,updated_at = UTC_TIMESTAMP(6) WHERE quotation_id = ?',[decision === 'approve' ? 'approved':'rejected',actor.id,note ?? null,quotationId]);
  await history(c,actor,q,`review_${decision}`);
  return { status:decision === 'approve' ? 'approved':'rejected' };
 });
}
