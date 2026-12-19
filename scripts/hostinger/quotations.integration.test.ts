import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';
const socketPath = process.env.HOSTINGER_TEST_SOCKET;
describe.skipIf(!socketPath)('Hostinger quotation drafts and internal reviews', () => {
 let pool: mysql.Pool, handler: (r: Request) => Promise<Response>, firstId = '', sentToken = '';
 const fin = randomUUID(), head = randomUUID(), head2 = randomUUID(), owner = randomUUID(), other = randomUUID(), lead = randomUUID(), tokens = new Map<string,string>();
 const input = { leadId:lead, items:[{ service_id:null,name:'Construction Drawings',amount:1000,kind:'service' }], advanceAmount:590, gstEnabled:true, mode:'draft', paymentType:'parts',partsCount:2,paymentSchedule:[{ stage:'Advance',amount:590 },{ stage:'Balance',amount:590 }] };
 async function call(actor: string, action: string, data?: unknown) {
  const response = await handler(new Request('https://crm.example.invalid/api/hostinger/account',{ method:'POST',headers:{ origin:'https://crm.example.invalid',cookie:`__Host-crm_session=${tokens.get(actor)}` },body:JSON.stringify({ action,data }) }));
  return { status:response.status,body:await response.json() };
 }
 async function publicCall(action: string, data: unknown, origin = 'https://crm.example.invalid') {
  const response = await handler(new Request('https://crm.example.invalid/api/public/hostinger-quotation',{ method:'POST',headers:{ origin },body:JSON.stringify({ action,data }) }));
  return { status:response.status,body:await response.json() };
 }
 beforeAll(async () => {
  pool = mysql.createPool({ socketPath,user:'root',multipleStatements:true,timezone:'Z' }); await pool.query('CREATE DATABASE quotation_test'); await pool.end();
  pool = mysql.createPool({ socketPath,user:'root',database:'quotation_test',multipleStatements:true,timezone:'Z' });
  for (const path of ['mysql-baseline.sql','hostinger-login-tables.sql','mysql/quotation-schema.sql','mysql/lead-support-schema.sql','mysql/payment-schema.sql']) await pool.query(readFileSync(`deploy/hostinger/${path}`,'utf8'));
  // Additive login import must be repeatable without resetting identities.
  await pool.query(readFileSync('deploy/hostinger/hostinger-login-tables.sql','utf8'));
  for (const [id,role] of [[head,'sales_head'],[head2,'sales_head'],[owner,'sales_executive'],[other,'sales_executive'],[fin,'finance_executive']]) {
   await pool.execute('INSERT INTO profiles (id,email,full_name,is_active,joined_on,manager_id) VALUES (?, ?, ?, 1, ?, ?)',[id,`${id}@example.invalid`,'Synthetic', '2026-11-04',id === owner ? head:null]);
   await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?, ?, ?)',[randomUUID(),id,role]);
   await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?, ?, UTC_TIMESTAMP(6))',[id,`${id}@example.invalid`]);
   const session = createSession(); tokens.set(id,session.token);
   await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?, ?, ?)',[session.tokenHash,id,session.expiresAt]);
  }
  await pool.execute("INSERT INTO leads (id,user_id,assigned_to,name,email,status,project_type) VALUES (?, ?, ?, 'Synthetic customer', 'customer@example.invalid', 'interested', 'full_home')",[lead,owner,owner]);
  handler = createAccountHandler({ pool,origin:'https://crm.example.invalid',consumeRateLimit:async () => true });
 });
 afterAll(async () => { if (pool) { await pool.query('DROP DATABASE quotation_test'); await pool.end(); } });
 it('saves default GST at 18%, 48-hour expiry and returns no customer token',async () => {
  const result = await call(owner,'save-quotation-draft', { ...input,gstEnabled:undefined }); expect(result.status).toBe(201); firstId = result.body.quotation.id;
  expect(result.body.quotation.total_amount).toBe(1180); expect(result.body.quotation.gst_amount).toBe(180); expect(result.body.quotation.public_token).toBe('');
  expect(new Date(result.body.quotation.valid_until).getTime()-new Date(result.body.quotation.sent_at).getTime()).toBe(48*60*60*1000);
  expect((await call(owner,'quotations')).body.quotations[0].id).toBe(firstId);
 });
 it('blocks unrelated sales employees and rejects caller-supplied status or send mode',async () => {
  expect((await call(other,'quotations')).body.quotations).toEqual([]);
  expect((await call(other,'save-quotation-draft',input)).status).toBe(404);
  expect((await call(owner,'save-quotation-draft',{ ...input,status:'paid' })).status).toBe(400);
  expect((await call(owner,'save-quotation-draft',{ ...input,mode:'send' })).status).toBe(400);
 });
 it('rejects original discounts and inconsistent payment parts',async () => {
  expect((await call(owner,'save-quotation-draft',{ ...input,discountPercent:5 })).status).toBe(400);
  expect((await call(owner,'save-quotation-draft',{ ...input,advanceAmount:500 })).status).toBe(400);
  expect((await call(owner,'save-quotation-draft',{ ...input,paymentSchedule:[{ stage:'Advance',amount:590 },{ stage:'Balance',amount:500 }] })).status).toBe(400);
 });
 it('requires revision notes, enforces combined 10% discount and keeps 5% revisions ready internally',async () => {
  expect((await call(owner,'save-quotation-draft',{ ...input,reviseOf:firstId })).status).toBe(400);
  expect((await call(owner,'save-quotation-draft',{ ...input,reviseOf:firstId,revisionNote:'Synthetic revision',discountPercent:10,discountAmount:1 })).status).toBe(400);
  const q = await call(owner,'save-quotation-draft',{ ...input,reviseOf:firstId,revisionNote:'Five percent',discountPercent:5,advanceAmount:561,paymentSchedule:[{ stage:'Advance',amount:561 },{ stage:'Balance',amount:560 }] }); expect(q.status).toBe(201); expect(q.body.quotation.version).toBe(2);
  expect((await call(owner,'request-quotation-review',{ quotationId:q.body.quotation.id })).body.status).toBe('ready');
 });
 it('holds above-5% revisions for Head approval and refuses self-approval',async () => {
  const q = await call(owner,'save-quotation-draft',{ ...input,reviseOf:firstId,revisionNote:'Six percent',discountPercent:6,advanceAmount:555,paymentSchedule:[{ stage:'Advance',amount:555 },{ stage:'Balance',amount:554 }] }); expect(q.status).toBe(201);
  expect((await call(owner,'request-quotation-review',{ quotationId:q.body.quotation.id })).body.status).toBe('pending');
  expect((await call(owner,'decide-quotation-review',{ quotationId:q.body.quotation.id,decision:'approve' })).status).toBe(403);
  expect((await call(head,'decide-quotation-review',{ quotationId:q.body.quotation.id,decision:'approve' })).body.status).toBe('approved');
  const [rows] = await pool.execute<mysql.RowDataPacket[]>('SELECT status FROM quotations WHERE id = ?',[q.body.quotation.id]); expect(rows[0].status).toBe('draft');
 });
 it('holds GST-off drafts and never queues a customer email during internal review',async () => {
  const q = await call(owner,'save-quotation-draft',{ ...input,gstEnabled:false,advanceAmount:500,paymentSchedule:[{ stage:'Advance',amount:500 },{ stage:'Balance',amount:500 }] }); expect(q.status).toBe(201);
  expect((await call(owner,'request-quotation-review',{ quotationId:q.body.quotation.id })).body.status).toBe('pending');
  expect((await call(other,'decide-quotation-review',{ quotationId:q.body.quotation.id,decision:'approve' })).status).toBe(404);
  const listed = (await call(head,'quotations')).body.quotations.find((r: { id:string }) => r.id === q.body.quotation.id); expect(listed.gst_required).toBe(true); expect(listed.public_token).toBe('');
 });
 it('lets any Sales Head decide a GST-off review and asks every one of them',async () => {
  const q = await call(owner,'save-quotation-draft',{ ...input,gstEnabled:false,advanceAmount:500,paymentSchedule:[{ stage:'Advance',amount:500 },{ stage:'Balance',amount:500 }] }); expect(q.status).toBe(201);
  expect((await call(owner,'request-quotation-review',{ quotationId:q.body.quotation.id })).body.status).toBe('pending');
  const [stamped] = await pool.execute<mysql.RowDataPacket[]>('SELECT reviewer_id FROM hostinger_quotation_reviews WHERE quotation_id = ?',[q.body.quotation.id]);
  expect(stamped[0].reviewer_id).toBe(head);
  const [asked] = await pool.execute<mysql.RowDataPacket[]>('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title = ? AND body = ?',[head2,'Quotation approval requested',q.body.quotation.quote_number]);
  expect(Number(asked[0].n)).toBe(1);
  expect((await call(head2,'my-approvals')).body.some((r: { id: string }) => r.id === q.body.quotation.id)).toBe(true);
  expect((await call(owner,'decide-quotation-review',{ quotationId:q.body.quotation.id,decision:'approve' })).status).toBe(403);
  expect((await call(head2,'decide-quotation-review',{ quotationId:q.body.quotation.id,decision:'approve' })).body.status).toBe('approved');
 });
 it('blocks customer delivery before review and public access to internal drafts',async () => {
  expect((await call(owner,'send-quotation',{ quotationId:firstId })).status).toBe(409);
  const [rows] = await pool.execute<mysql.RowDataPacket[]>('SELECT public_token FROM quotations WHERE id = ?',[firstId]);
  expect((await publicCall('read',{ token:rows[0].public_token })).status).toBe(404);
  expect((await publicCall('document',{ token:rows[0].public_token })).status).toBe(404);
  expect((await call(other,'send-quotation',{ quotationId:firstId })).status).toBe(404);
 });
 it('queues one email under concurrent sends and grants exactly 48 hours from sending',async () => {
  expect((await call(owner,'request-quotation-review',{ quotationId:firstId })).body.status).toBe('ready');
  const results = await Promise.all([call(owner,'send-quotation',{ quotationId:firstId }),call(owner,'send-quotation',{ quotationId:firstId })]);
  expect(results.map((r) => r.status)).toEqual([200,200]); expect(results[0].body.url).toBe(results[1].body.url);
  sentToken = new URL(results[0].body.url).pathname.split('/').pop() ?? '';
  const [q] = await pool.execute<mysql.RowDataPacket[]>('SELECT sent_at,valid_until FROM quotations WHERE id = ?',[firstId]);
  expect(new Date(q[0].valid_until).getTime()-new Date(q[0].sent_at).getTime()).toBe(48*60*60*1000);
  const [jobs] = await pool.execute<mysql.RowDataPacket[]>('SELECT COUNT(*) n FROM hostinger_lead_email_jobs WHERE event_key = ?',[`quotation:${firstId}:sent`]); expect(Number(jobs[0].n)).toBe(1);
 });
 it('allowlists public fields and stored billing settings, refusing cross-origin decisions',async () => {
  await pool.execute('INSERT INTO app_settings (`key`,value) VALUES (?,?)',['company_billing',JSON.stringify({ company_name:'Synthetic company',phone:'9999999999',private_key:'never-return' })]);
  const doc = await publicCall('document',{ token:sentToken }); expect(doc.status).toBe(200); expect(doc.body.quotation.total_amount).toBe(1180);
  expect(doc.body.billing.company_name).toBe('Synthetic company'); expect(doc.body.billing.private_key).toBeUndefined();
  for (const k of ['id','lead_id','created_by','public_token','payment_reference','revision_note']) expect(doc.body.quotation[k]).toBeUndefined();
  expect(doc.body.quotation.items[0].service_id).toBeUndefined();
  expect((await publicCall('respond',{ token:sentToken,decision:'approve' },'https://unrelated.invalid')).status).toBe(403);
  expect((await publicCall('respond',{ token:sentToken,decision:'approve',amount:1 })).status).toBe(400);
 });
 it('requires feedback and records customer acceptance without qualifying the lead or creating a project',async () => {
  expect((await publicCall('respond',{ token:sentToken,decision:'deny' })).status).toBe(400);
  expect((await publicCall('respond',{ token:sentToken,decision:'approve' })).body.status).toBe('approved');
  expect((await publicCall('respond',{ token:sentToken,decision:'approve' })).body.status).toBe('approved');
  expect((await publicCall('respond',{ token:sentToken,decision:'deny',remark:'Different layout' })).status).toBe(409);
  const [requests] = await pool.execute<mysql.RowDataPacket[]>("SELECT r.amount,r.status,r.purpose FROM payment_requests r JOIN quotations q ON q.id = r.quotation_id WHERE q.lead_id = ?",[lead]);
  expect(requests.map((r) => [Number(r.amount),r.status,r.purpose])).toEqual([[590,'pending','advance']]);
  const [told] = await pool.execute<mysql.RowDataPacket[]>("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title = 'Advance payment request'",[fin]); expect(Number(told[0].n)).toBe(1);
  expect((await call(fin,'payments')).body.payments).toHaveLength(1);
  const [rows] = await pool.execute<mysql.RowDataPacket[]>('SELECT status FROM leads WHERE id = ?',[lead]); expect(rows[0].status).toBe('interested');
  const [projects] = await pool.execute<mysql.RowDataPacket[]>('SELECT COUNT(*) n FROM projects WHERE lead_id = ?',[lead]); expect(Number(projects[0].n)).toBe(0);
 });
 it('invalidates the previous public link only when the revision is sent',async () => {
  const revision = await call(owner,'save-quotation-draft',{ ...input,reviseOf:firstId,revisionNote:'New deliverables' }); expect(revision.status).toBe(201);
  expect((await publicCall('read',{ token:sentToken })).status).toBe(200);
  await call(owner,'request-quotation-review',{ quotationId:revision.body.quotation.id });
  const sent = await call(owner,'send-quotation',{ quotationId:revision.body.quotation.id }); expect(sent.status).toBe(200);
  expect((await publicCall('read',{ token:sentToken })).status).toBe(404);
  expect((await publicCall('document',{ token:sentToken })).status).toBe(404);
  sentToken = new URL(sent.body.url).pathname.split('/').pop() ?? '';
  expect((await publicCall('read',{ token:sentToken })).status).toBe(200);
 });
 it('rejects expired quotation views, documents and customer decisions',async () => {
  await pool.execute('UPDATE quotations SET valid_until = ? WHERE public_token = ?',['2020-01-01T00:00:00.000Z',sentToken]);
  expect((await publicCall('read',{ token:sentToken })).status).toBe(404);
  expect((await publicCall('document',{ token:sentToken })).status).toBe(404);
  expect((await publicCall('respond',{ token:sentToken,decision:'approve' })).status).toBe(404);
 });
 it('does not let GST-off drafts bypass a pending approval',async () => {
  const draft = await call(owner,'save-quotation-draft',{ ...input,gstEnabled:false,advanceAmount:500,paymentSchedule:[{ stage:'Advance',amount:500 },{ stage:'Balance',amount:500 }] });
  await call(owner,'request-quotation-review',{ quotationId:draft.body.quotation.id });
  expect((await call(owner,'send-quotation',{ quotationId:draft.body.quotation.id })).status).toBe(409);
  await call(head,'decide-quotation-review',{ quotationId:draft.body.quotation.id,decision:'approve' });
  expect((await call(owner,'send-quotation',{ quotationId:draft.body.quotation.id })).status).toBe(200);
 });
});
