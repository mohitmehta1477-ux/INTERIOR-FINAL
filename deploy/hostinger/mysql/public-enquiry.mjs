import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withTransaction } from './transaction.mjs';
import { queueLeadEmail } from './lead-email.mjs';
import { adCampaignByCode } from './ads-task.mjs';
import { PROPERTY_TYPES, BHK_OPTIONS, REQUIREMENTS, BUDGET_RANGES, HEARD_FROM_OPTIONS, REQUIREMENT_TO_PROJECT_TYPE, budgetValueOf } from '../../../src/lib/enquiry-options.ts';
const choice = (options) => z.string().refine((v) => options.includes(v));
const file = z.object({ name: z.string().min(1).max(200), type: z.enum(['application/pdf', 'image/jpeg', 'image/jpg', 'image/png']), data: z.string().max(14000000) }).strict().nullable().optional();
export const publicEnquirySchema = z.object({
 name: z.string().trim().min(2).max(100), phone: z.string().trim().regex(/^[0-9+\-\s()]{7,20}$/), email: z.string().trim().email().max(191),
 property_type: choice(PROPERTY_TYPES), bhk: choice(BHK_OPTIONS), carpet_area: z.string().regex(/^\d{1,6}$/).refine((v) => Number(v) > 0),
 requirement: choice(REQUIREMENTS), budget_range: choice(BUDGET_RANGES.map((v) => v.label)), pincode: z.string().regex(/^\d{6}$/),
 address: z.string().max(300).default(''), city: z.string().max(100).default(''), state: z.string().max(100).default(''),
 heard_from: choice(HEARD_FROM_OPTIONS), message: z.string().max(1000).default(''), company_website: z.string().max(200).default(''), layout: file, picture: file, ad: z.string().max(20).optional(),
}).strict();
const digits = (s) => (s ?? '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');

export function decodeEnquiryFile(input) {
 if (!input) return null;
 if (input.data.length > 13981016 || input.data.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(input.data)) throw new Error('invalid-enquiry-file');
 const bytes = Buffer.from(input.data, 'base64');
 if (!bytes.length || bytes.length > 10 * 1024 * 1024 || bytes.toString('base64') !== input.data) throw new Error('invalid-enquiry-file');
 const png = bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
 const jpg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
 const pdf = bytes.subarray(0, 5).toString() === '%PDF-';
 if (!(input.type === 'image/png' ? png : input.type === 'application/pdf' ? pdf : jpg)) throw new Error('invalid-enquiry-file');
 return { ...input, bytes };
}
/** Who a new enquiry goes to: the executive who already has this phone or email, otherwise the sales person with the
 * fewest leads. Locks the same rows in the same order as every other lead creation, so two enquiries at once agree. */
export async function enquiryOwner(connection, phone, email) {
 await connection.execute('SELECT id FROM profiles ORDER BY id FOR UPDATE');
 const [existing] = await connection.execute('SELECT assigned_to, phone, email FROM leads ORDER BY created_at, id FOR UPDATE');
 const number = digits(phone), address = (email ?? '').trim().toLowerCase();
 const original = existing.find((r) => (number && digits(r.phone) === number) || (address && (r.email ?? '').trim().toLowerCase() === address));
 const [candidates] = await connection.execute("SELECT p.id FROM profiles p WHERE p.is_active = 1 AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = p.id AND r.role IN ('sales_executive','sales_head','super_admin')) AND (EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = p.id AND r.role = 'sales_executive') OR NOT EXISTS (SELECT 1 FROM profiles e JOIN user_roles er ON er.user_id = e.id WHERE e.is_active = 1 AND er.role = 'sales_executive')) ORDER BY p.id");
 candidates.sort((a,b) => existing.filter((r) => r.assigned_to === a.id).length - existing.filter((r) => r.assigned_to === b.id).length || a.id.localeCompare(b.id));
 return original?.assigned_to ?? candidates[0]?.id ?? null;
}
export async function submitPublicEnquiry(pool, input) {
 const data = publicEnquirySchema.parse(input);
 if (data.company_website) return { leadCode: 'IHE-RECEIVED', emailSent: false };
 const layout = decodeEnquiryFile(data.layout), picture = decodeEnquiryFile(data.picture);
 return withTransaction(pool, async (connection) => {
   const owner = await enquiryOwner(connection, data.phone, data.email);
   const campaign = await adCampaignByCode(connection, data.ad);
   if (!owner) throw new Error('sales-assignment-unavailable');
   const id = randomUUID(), leadCode = `IHE-${id.slice(0,8).toUpperCase()}`;
   const values = { id, lead_code: leadCode, user_id: owner, assigned_to: owner, created_by: null, name: data.name, phone: data.phone, email: data.email.toLowerCase(), city: data.city || null, state: data.state || null, property_type: data.property_type, project_type: REQUIREMENT_TO_PROJECT_TYPE[data.requirement], bhk: data.bhk, area_sqft: Number(data.carpet_area), requirement: data.requirement, budget: budgetValueOf(data.budget_range), pincode: data.pincode, address: data.address || null, heard_from: data.heard_from, source: campaign?.source ?? data.heard_from, status: 'follow_up', notes: [`Budget range: ${data.budget_range}`, data.message].filter(Boolean).join('\n\n'), layout_url: layout ? randomUUID() : null, picture_url: picture ? randomUUID() : null };
   const keys = Object.keys(values);
   await connection.execute(`INSERT INTO leads (${keys.map((k) => '`' + k + '`').join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map((k) => values[k]));
   for (const [kind, upload] of [['layout', layout], ['picture', picture]]) if (upload) await connection.execute('INSERT INTO hostinger_lead_files (id, lead_id, kind, name, mime, bytes) VALUES (?, ?, ?, ?, ?, ?)', [values[`${kind}_url`], id, kind, upload.name, upload.type, upload.bytes]);
   // An enquiry that came through an ad's link is marked with its campaign for Lead Desk and the Marketing report.
   if (campaign) await connection.execute('INSERT INTO hostinger_ads_leads (lead_id,campaign_id,provider) VALUES (?,?,?)', [id, campaign.id, campaign.provider]);
   await connection.execute("INSERT INTO audit_logs (id, actor_id, entity_type, entity_id, entity_label, action) VALUES (?, NULL, 'lead', ?, ?, 'public_enquiry')", [randomUUID(), id, data.name]);
   await connection.execute("INSERT INTO notifications (id,user_id,title,body,link,is_read) VALUES (?, ?, ?, ?, '/leads', 0)", [randomUUID(), owner, 'New enquiry received', `${data.name} · ${leadCode}`]);
   await queueLeadEmail(connection, `enquiry-${id}`, data.email, 'Your enquiry — Interior Home Expert', `Hello ${data.name},\nThank you for sharing your project with Interior Home Expert. Your enquiry reference is ${leadCode}. Our team will contact you about your requirements.\nWarm regards,\nInterior Home Expert`);
   return { leadCode, emailSent: false };
 });
}
