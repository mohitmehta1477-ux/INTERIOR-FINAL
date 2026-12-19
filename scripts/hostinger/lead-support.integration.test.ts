import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';
import { scanStaleLeads, verifyLeadJobToken } from '../../deploy/hostinger/mysql/lead-alerts.mjs';
import { drainLeadEmails, createLeadMailer } from '../../deploy/hostinger/mysql/lead-email.mjs';
import { decodeEnquiryFile } from '../../deploy/hostinger/mysql/public-enquiry.mjs';
import { byText } from "@/lib/checked";
const socketPath = process.env.HOSTINGER_TEST_SOCKET;
describe('lead support validation', () => {
 it('rejects a false PDF and files over 10 MB', () => {
  expect(() => decodeEnquiryFile({ name: 'bad.pdf', type: 'application/pdf', data: Buffer.from('not a PDF').toString('base64') })).toThrow('invalid-enquiry-file');
  expect(() => decodeEnquiryFile({ name: 'large.pdf', type: 'application/pdf', data: Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(10 * 1024 * 1024)]).toString('base64') })).toThrow('invalid-enquiry-file');
 });
 it('requires a private cron token and rejects incorrect or absent tokens', () => {
  const token = 'synthetic-test-token-32-characters-long';
  expect(verifyLeadJobToken(new Request('https://example.invalid', { headers: { authorization: `Bearer ${token}` } }), token)).toBe(true);
  expect(verifyLeadJobToken(new Request('https://example.invalid'), token)).toBe(false);
  expect(verifyLeadJobToken(new Request('https://example.invalid', { headers: { authorization: 'Bearer wrong' } }), token)).toBe(false);
  expect(createLeadMailer({})).toBeNull();
 });
});
describe.skipIf(!socketPath)('public lead support on real isolated MySQL', () => {
 let pool: mysql.Pool, handler: (r: Request) => Promise<Response>, leadId = '', fileId = '';
 const owner = randomUUID(), other = randomUUID(), head = randomUUID();
 const tokens = new Map<string,string>(); const delivered: { event_key: string; subject: string; body: string }[] = [];
 const send = async (job: { event_key: string; subject: string; body: string }) => { delivered.push(job); };
 const input = { name: 'Synthetic public enquiry', phone: '9876543210', email: 'public@example.invalid', property_type: 'Residential', bhk: '3 BHK', carpet_area: '1200', requirement: 'Construction Drawings', budget_range: '15-25 Lakh', pincode: '110001', address: 'Synthetic address', city: 'Delhi', state: 'Delhi', heard_from: 'Website', message: 'Private requirement', company_website: '', layout: { name: 'plan.pdf', type: 'application/pdf', data: Buffer.from('%PDF-1.4\nSynthetic test').toString('base64') }, picture: null };
 async function publicCall(data: unknown, origin = 'https://crm.example.invalid') { return handler(new Request('https://crm.example.invalid/api/public/hostinger-enquiry', { method: 'POST', headers: { origin }, body: JSON.stringify(data) })); }
 async function call(actor: string, action: string, data?: unknown) { return handler(new Request('https://crm.example.invalid/api/hostinger/account', { method: 'POST', headers: { origin: 'https://crm.example.invalid', cookie: `__Host-crm_session=${tokens.get(actor)}` }, body: JSON.stringify({ action, data }) })); }
 beforeAll(async () => {
  pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' });
  await pool.query('CREATE DATABASE lead_support_test'); await pool.end();
  pool = mysql.createPool({ socketPath, user: 'root', database: 'lead_support_test', multipleStatements: true, timezone: 'Z' });
  for (const path of ['mysql-baseline.sql','mysql/auth-schema.sql','mysql/rate-limit-schema.sql','mysql/lead-support-schema.sql']) await pool.query(readFileSync(`deploy/hostinger/${path}`, 'utf8'));
  for (const [id, role] of [[owner,'sales_executive'],[other,'sales_executive'],[head,'sales_head']]) {
   await pool.execute('INSERT INTO profiles (id,email,full_name,is_active,joined_on,manager_id) VALUES (?, ?, ?, 1, ?, ?)', [id, `${id}@example.invalid`, 'Synthetic employee', '2026-11-02', id === owner ? head : null]);
   await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?, ?, ?)', [randomUUID(),id,role]);
   await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?, ?, UTC_TIMESTAMP(6))', [id,`${id}@example.invalid`]);
   const session = createSession(); tokens.set(id,session.token);
   await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?, ?, ?)', [session.tokenHash,id,session.expiresAt]);
  }
  handler = createAccountHandler({ pool, origin: 'https://crm.example.invalid', consumeRateLimit: async () => true, sendEmail: async (job: { event_key: string; subject: string; body: string }) => { delivered.push(job); } });
 });
 afterAll(async () => { if (pool) { await pool.query('DROP DATABASE lead_support_test'); await pool.end(); } });
 it('stores a public enquiry, exact budget, private attachment, and no private response fields', async () => {
  const r = await publicCall(input); expect(r.status).toBe(201); const body = await r.json();
  expect(Object.keys(body).toSorted()).toEqual(['emailSent','leadCode']); expect(body.emailSent).toBe(false);
  const [rows] = await pool.execute<mysql.RowDataPacket[]>('SELECT * FROM leads WHERE lead_code = ?', [body.leadCode]); leadId = rows[0].id; fileId = rows[0].layout_url;
  expect(Number(rows[0].budget)).toBe(1500000); expect(rows[0].requirement).toBe('Construction Drawings');
  await pool.execute('UPDATE leads SET assigned_to = ?, user_id = ? WHERE id = ?', [owner,owner,leadId]);
  const response = await call(owner,'lead-file',{ fileId }); expect(response.status).toBe(200); expect((await response.json()).file.data).toBe(input.layout.data);
  expect((await call(other,'lead-file',{ fileId })).status).toBe(404);
 });
 it('routes normalized duplicates to the original owner without exposing that owner', async () => {
  expect((await publicCall({ ...input, phone: '+91 98765 43210', email: 'PUBLIC@example.invalid', layout: null })).status).toBe(201);
  const [rows] = await pool.execute<mysql.RowDataPacket[]>('SELECT assigned_to FROM leads'); expect(rows.every((r) => r.assigned_to === owner)).toBe(true);
 });
 it('rejects cross-origin and caller-supplied ownership, and honeypot stores no lead', async () => {
  expect((await publicCall(input,'https://evil.example.invalid')).status).toBe(403);
  expect((await publicCall({ ...input, assigned_to: other })).status).toBe(400);
  const [before] = await pool.query<mysql.RowDataPacket[]>('SELECT COUNT(*) total FROM leads');
  expect((await publicCall({ ...input, company_website: 'bot' })).status).toBe(201);
  const [after] = await pool.query<mysql.RowDataPacket[]>('SELECT COUNT(*) total FROM leads'); expect(after[0].total).toBe(before[0].total);
 });
 it('retains persisted leads when email transport fails and retries without resending successful jobs', async () => {
  const log = vi.spyOn(console,'error').mockImplementation(() => {});
  try { const result = await drainLeadEmails(pool,async () => { throw new Error('private transport error'); }); expect(result.failed).toBe(2); } finally { log.mockRestore(); }
  await pool.query('UPDATE hostinger_lead_email_jobs SET available_at = UTC_TIMESTAMP(6)');
  expect((await drainLeadEmails(pool,send)).sent).toBe(2); expect((await drainLeadEmails(pool,send)).sent).toBe(0);
 });
 it('queues follow-up and polite closure email without internal notes or dead label', async () => {
  expect((await call(owner,'log-activity',{ lead_id: leadId, activity_type: 'call', notes: 'secret staff notes', outcome: null, nextFollowUp: '2026-11-05' })).status).toBe(201);
  expect((await call(owner,'update-lead',{ id: leadId, changes: { status: 'lost', notes: 'Marked dead — reason: private internal reason' } })).status).toBe(200);
  const [jobs] = await pool.query<mysql.RowDataPacket[]>("SELECT subject,body FROM hostinger_lead_email_jobs WHERE status = 'pending'"); expect(jobs).toHaveLength(2);
  expect(jobs.some((j) => j.body.includes('2026-11-05'))).toBe(true);
  expect(jobs.every((j) => !/secret staff notes|private internal reason|dead/i.test(`${j.subject} ${j.body}`))).toBe(true);
 });
 it('warns at one day, escalates at two, excludes dead leads and deduplicates scans', async () => {
  await pool.execute('INSERT INTO leads (id,user_id,assigned_to,name,status,project_type,created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [randomUUID(),owner,owner,'Warning synthetic','follow_up','other','2026-11-01 09:00:00']);
  await pool.execute('INSERT INTO leads (id,user_id,assigned_to,name,status,project_type,created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [randomUUID(),owner,owner,'Stale synthetic','follow_up','other','2026-10-31 09:00:00']);
  const result = await scanStaleLeads(pool,new Date('2026-11-02T09:00:00Z')); expect(result.escalated).toBe(1); expect(result.warned).toBe(1);
  expect((await scanStaleLeads(pool,new Date('2026-11-02T09:00:00Z'))).escalated).toBe(0);
  const [rows] = await pool.query<mysql.RowDataPacket[]>("SELECT user_id FROM notifications WHERE title LIKE '%Stale synthetic%'"); expect(rows).toHaveLength(2); expect(rows.map((r) => String(r.user_id)).toSorted(byText)).toEqual([owner,head].toSorted(byText));
 });
});
