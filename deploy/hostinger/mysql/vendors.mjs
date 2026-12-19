import { randomUUID } from 'node:crypto';
import { withTransaction } from './transaction.mjs';
import { requireActor, constructionHead, vendorEligible } from './execution-access.mjs';
import { amount, Money, jsonArray } from './money.mjs';

export function vendorItems(items) {
  return jsonArray(items).map((item, index) => ({ index, name: typeof item.name === 'string' ? item.name : '', description: typeof item.description === 'string' ? item.description : '', quantity: item.quantity ?? 1, unit: typeof item.unit === 'string' ? item.unit : '' }));
}
export function calculateBid(items, rates) {
  const lines = jsonArray(items);
  if (!Array.isArray(rates) || rates.length !== lines.length || !lines.length) throw new Error('fill-every-item-rate');
  return rates.reduce((total, rate, index) => {
    const value = amount(rate);
    if (value.lte(0) || value.gt('100000000') || value.decimalPlaces() > 10) throw new Error('invalid-item-rate');
    const quantity = lines[index].quantity ?? 1;
    const exact = typeof quantity === 'number' && Number.isFinite(quantity) && Math.abs(quantity) <= Number.MAX_SAFE_INTEGER ? String(quantity) : quantity;
    const qty = amount(exact);
    if (qty.lte(0)) throw new Error('invalid-item-quantity');
    return total.plus(value.times(qty).toDecimalPlaces(2));
  }, new Money(0)).toFixed(2);
}
export async function listVendorOpportunities(pool, token) {
  const actor = await requireActor(pool, token);
  if (!actor.roles.includes('vendor')) throw new Error('permission-denied');
  const [rows] = await pool.execute("SELECT p.id, p.quotation_id, p.name, p.customer_name, p.selected_vendor_id, l.pincode, q.items FROM projects p JOIN quotations q ON q.id = p.quotation_id JOIN leads l ON l.id = p.lead_id JOIN vendors v ON v.user_id = ? AND v.is_active = 1 WHERE p.parent_project_id IS NOT NULL AND TRIM(l.pincode) = v.pincode AND (p.selected_vendor_id IS NULL OR p.selected_vendor_id = ?) AND p.status NOT IN ('closed','completed','cancelled') ORDER BY p.created_at DESC", [actor.id, actor.id]);
  const output = [];
  for (const row of rows) {
    const [bids] = await pool.execute('SELECT rates,total,submitted_at FROM vendor_bids WHERE project_id = ? AND vendor_id = ?', [row.id, actor.id]);
    output.push({ projectId: row.id, quotationId: row.quotation_id, projectName: row.name, customerName: row.customer_name, pincode: row.pincode, selected: row.selected_vendor_id === actor.id, items: vendorItems(row.items), bid: bids[0] ? { rates: jsonArray(bids[0].rates), total: bids[0].total, submitted_at: bids[0].submitted_at } : null });
  }
  return output;
}
export async function submitVendorBid(pool, token, projectId, rates) {
  const actor = await requireActor(pool, token);
  return withTransaction(pool, async (connection) => {
    const [projects] = await connection.execute('SELECT id,quotation_id,selected_vendor_id,department_id,name FROM projects WHERE id = ? FOR UPDATE', [projectId]);
    const project = projects[0];
    if (!project || project.selected_vendor_id || !await vendorEligible(connection, actor.id, projectId)) throw new Error('quotation-not-open');
    const [quotes] = await connection.execute('SELECT items FROM quotations WHERE id = ? FOR UPDATE', [project.quotation_id]);
    if (!quotes[0]) throw new Error('quotation-not-found');
    const total = calculateBid(quotes[0].items, rates);
    const [existing] = await connection.execute('SELECT id FROM vendor_bids WHERE project_id = ? AND vendor_id = ?', [projectId, actor.id]);
    const id = existing[0]?.id ?? randomUUID();
    await connection.execute('INSERT INTO vendor_bids (id,project_id,vendor_id,quotation_id,rates,total) VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE rates = VALUES(rates),total = VALUES(total),quotation_id = VALUES(quotation_id),submitted_at = UTC_TIMESTAMP(6)', [id, projectId, actor.id, project.quotation_id, JSON.stringify(rates), total]);
    const [heads] = await connection.execute('SELECT head_id FROM departments WHERE id = ?', [project.department_id]);
    if (heads[0]?.head_id) await connection.execute('INSERT INTO notifications (id,user_id,title,body,link,is_read) VALUES (?,?,?,?,?,0)', [randomUUID(), heads[0].head_id, 'Vendor rates submitted', project.name, `/projects/${projectId}`]);
    return { id };
  });
}
export async function selectVendor(pool, token, projectId, vendorId) {
  const actor = await requireActor(pool, token);
  return withTransaction(pool, async (connection) => {
    const [projects] = await connection.execute('SELECT id,name,selected_vendor_id FROM projects WHERE id = ? FOR UPDATE', [projectId]);
    const project = projects[0];
    if (!project || !await constructionHead(connection, actor.id, projectId)) throw new Error('construction-head-required');
    if (project.selected_vendor_id) throw new Error('vendor-already-fixed');
    const [bids] = await connection.execute('SELECT id FROM vendor_bids WHERE project_id = ? AND vendor_id = ?', [projectId, vendorId]);
    if (!bids[0] || !await vendorEligible(connection, vendorId, projectId)) throw new Error('matching-active-bid-required');
    await connection.execute('UPDATE projects SET selected_vendor_id = ?,updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [vendorId, projectId]);
    await connection.execute('INSERT INTO notifications (id,user_id,title,body,link,is_read) VALUES (?,?,?,?,?,0)', [randomUUID(), vendorId, 'You have been selected', project.name, '/vendors']);
    await connection.execute('INSERT INTO project_updates (id,project_id,event_type,title,actor_id,is_internal,email_sent) VALUES (?,?,?,?,?,1,0)', [randomUUID(), projectId, 'vendor_selected', 'Construction Head fixed a vendor', actor.id]);
    return { projectId, vendorId };
  });
}
export async function compareVendorBids(pool, token, projectId) {
  const actor = await requireActor(pool, token);
  if (!actor.roles.includes('super_admin') && !await constructionHead(pool, actor.id, projectId)) throw new Error('permission-denied');
  const [bids] = await pool.execute('SELECT b.id,b.vendor_id,b.rates,b.total,b.submitted_at,v.name,v.phone,v.is_active FROM vendor_bids b JOIN vendors v ON v.user_id = b.vendor_id WHERE b.project_id = ? ORDER BY b.total,b.submitted_at', [projectId]);
  return bids.map((b) => ({ id: b.id, vendorId: b.vendor_id, name: b.name, phone: b.phone, active: Boolean(b.is_active), rates: jsonArray(b.rates), total: b.total, submittedAt: b.submitted_at }));
}
// ---- Hostinger request wrappers: strict input, Super Admin vendor accounts, allowlisted output ----
import { z } from 'zod';
import { hashPassword } from './auth.mjs';
import { normalizeEmployeePhone, isValidEmployeePhone } from '../../../src/lib/crm/phone-validation.mjs';
const vid = z.string().uuid();
async function superAdmin(pool, token) {
  const actor = await requireActor(pool, token);
  if (!actor.roles.includes('super_admin')) throw new Error('permission-denied');
  return actor;
}
const vendorSchema = z.object({
  name: z.string().trim().min(2).max(120), email: z.string().trim().toLowerCase().email().max(191),
  phone: z.string().transform(normalizeEmployeePhone).refine(isValidEmployeePhone, 'invalid-phone'),
  address: z.string().trim().min(3).max(500), pincode: z.string().trim().regex(/^\d{6}$/, 'invalid-pincode'),
  password: z.string().min(8).max(200),
}).strict();
export async function listVendorAccounts(pool, token) {
  await superAdmin(pool, token);
  const [rows] = await pool.execute('SELECT v.user_id,v.name,v.pincode,v.phone,v.address,v.is_active,p.email FROM vendors v LEFT JOIN profiles p ON p.id = v.user_id ORDER BY v.created_at DESC');
  return rows.map((r) => ({ id: r.user_id, name: r.name, email: r.email ?? null, phone: r.phone, address: r.address, pincode: r.pincode, active: Boolean(r.is_active) }));
}
export async function createVendorAccount(pool, token, input) {
  const d = vendorSchema.parse(input);
  await superAdmin(pool, token);
  const encoded = await hashPassword(d.password);
  return withTransaction(pool, async (c) => {
    const [dupe] = await c.execute('SELECT id FROM hostinger_identities WHERE email = ? UNION SELECT id FROM profiles WHERE LOWER(TRIM(email)) = ? LIMIT 1', [d.email, d.email]);
    if (dupe[0]) throw new Error('account-already-exists');
    const id = randomUUID();
    await c.execute('INSERT INTO profiles (id,email,full_name,phone,joined_on,designation,is_active) VALUES (?,?,?,?,?,?,1)', [id, d.email, d.name, d.phone, new Date().toISOString().slice(0, 10), 'Vendor']);
    await c.execute('INSERT INTO hostinger_identities (id,email,password_hash,email_verified_at) VALUES (?,?,?,UTC_TIMESTAMP(6))', [id, d.email, encoded]);
    await c.execute("INSERT INTO user_roles (id,user_id,role) VALUES (?,?,'vendor')", [randomUUID(), id]);
    await c.execute('INSERT INTO vendors (user_id,name,address,pincode,phone,is_active) VALUES (?,?,?,?,?,1)', [id, d.name, d.address, d.pincode, d.phone]);
    return { vendorId: id };
  });
}
export async function setVendorActive(pool, token, input) {
  const d = z.object({ vendorId: vid, active: z.boolean() }).strict().parse(input);
  await superAdmin(pool, token);
  return withTransaction(pool, async (c) => {
    const [r] = await c.execute('UPDATE vendors SET is_active = ? WHERE user_id = ?', [d.active ? 1 : 0, d.vendorId]);
    if (!r.affectedRows) throw new Error('vendor-not-found');
    await c.execute('UPDATE profiles SET is_active = ? WHERE id = ?', [d.active ? 1 : 0, d.vendorId]);
    if (!d.active) await c.execute('DELETE FROM hostinger_sessions WHERE user_id = ?', [d.vendorId]);
    return { ok: true };
  });
}
/** Only these keys ever reach a vendor screen, even if the query above grows. */
export function stripOpportunity(o) {
  return { projectId: o.projectId, projectName: o.projectName, customerName: o.customerName, pincode: o.pincode, selected: o.selected,
    items: o.items.map((i) => ({ index: i.index, name: i.name, description: i.description, quantity: i.quantity, unit: i.unit })),
    bid: o.bid ? { rates: o.bid.rates, total: o.bid.total, submitted_at: o.bid.submitted_at } : null };
}
export async function vendorOpportunitiesFor(pool, token) { return (await listVendorOpportunities(pool, token)).map(stripOpportunity); }
export async function submitBidFor(pool, token, input) {
  const d = z.object({ projectId: vid, rates: z.array(z.union([z.string(), z.number()])).min(1).max(500) }).strict().parse(input);
  return submitVendorBid(pool, token, d.projectId, d.rates.map(String));
}
export async function projectVendorBids(pool, token, input) {
  const d = z.object({ projectId: vid }).strict().parse(input);
  const actor = await requireActor(pool, token);
  const head = await constructionHead(pool, actor.id, d.projectId);
  if (!head && !actor.roles.includes('super_admin')) return { canView: false, canSelect: false, selectedVendorId: null, bids: [] };
  const [p] = await pool.execute('SELECT selected_vendor_id FROM projects WHERE id = ?', [d.projectId]);
  return { canView: true, canSelect: head && !p[0]?.selected_vendor_id, selectedVendorId: p[0]?.selected_vendor_id ?? null, bids: await compareVendorBids(pool, token, d.projectId) };
}
export async function selectVendorFor(pool, token, input) {
  const d = z.object({ projectId: vid, vendorId: vid }).strict().parse(input);
  return selectVendor(pool, token, d.projectId, d.vendorId);
}
