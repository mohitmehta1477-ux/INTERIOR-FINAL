import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll,afterAll,describe,it,expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';
const socketPath = process.env.HOSTINGER_TEST_SOCKET;
describe.skipIf(!socketPath)('Hostinger payment lifecycle on isolated MySQL',() => {
 let pool:mysql.Pool, handler:(r:Request) => Promise<Response>, quote='', request='', linkToken='', project='', stage='';
 const sales=randomUUID(),head=randomUUID(),exec=randomUUID(),delivery=randomUUID(),other=randomUUID(),salesHead=randomUUID(),outside=randomUUID(), lead=randomUUID(),tokens=new Map<string,string>();
 const origin='https://crm.example.invalid';
 const input={ leadId:lead,items:[{ service_id:null,name:'Design',amount:1000,kind:'service' }],advanceAmount:590,gstEnabled:true,mode:'draft',paymentType:'parts',partsCount:2,paymentSchedule:[{ stage:'Advance',amount:590 },{ stage:'Completion',amount:590 }] };
 async function call(actor:string,action:string,data?:unknown) { const res=await handler(new Request(`${origin}/api/hostinger/account`,{ method:'POST',headers:{ origin,cookie:`__Host-crm_session=${tokens.get(actor)}` },body:JSON.stringify({ action,data }) }));return { status:res.status,body:await res.json() }; }
 async function pub(action:string,data:unknown,from=origin) { const res=await handler(new Request(`${origin}/api/public/hostinger-payment`,{ method:'POST',headers:{ origin:from },body:JSON.stringify({ action,data }) }));return { status:res.status,body:await res.json() }; }
 beforeAll(async () => {
  pool=mysql.createPool({ socketPath,user:'root',multipleStatements:true,timezone:'Z' });await pool.query('CREATE DATABASE payment_test');await pool.end();
  pool=mysql.createPool({ socketPath,user:'root',database:'payment_test',multipleStatements:true,timezone:'Z' });
  for (const path of ['mysql-baseline.sql','hostinger-login-tables.sql','mysql/lead-support-schema.sql','mysql/quotation-schema.sql','mysql/payment-schema.sql','mysql/customer-schema.sql']) await pool.query(readFileSync(`deploy/hostinger/${path}`,'utf8'));
  await pool.query(readFileSync('deploy/hostinger/mysql/payment-schema.sql','utf8'));
  for (const [id,role] of [[sales,'sales_executive'],[head,'finance_head'],[exec,'finance_executive'],[delivery,'team_member'],[other,'finance_executive'],[salesHead,'sales_head'],[outside,'sales_executive']]) {
   await pool.execute('INSERT INTO profiles (id,email,full_name,is_active,joined_on,manager_id) VALUES (?,?,?,1,?,?)',[id,`${id}@example.invalid`,'Synthetic','2026-11-08',id===sales ? salesHead:id===exec ? head:null]);
   await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)',[randomUUID(),id,role]);
   await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?,?,UTC_TIMESTAMP(6))',[id,`${id}@example.invalid`]);
   const s=createSession();tokens.set(id,s.token);await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)',[s.tokenHash,id,s.expiresAt]);
  }
  await pool.execute("INSERT INTO leads (id,user_id,assigned_to,name,email,status,project_type) VALUES (?,?,?,'Synthetic payment customer','customer@example.invalid','interested','full_home')",[lead,sales,sales]);
  handler=createAccountHandler({ pool,origin,consumeRateLimit:async () => true });
  quote=(await call(sales,'save-quotation-draft',input)).body.quotation.id;
 });
 afterAll(async () => { if(pool) { await pool.query('DROP DATABASE payment_test');await pool.end(); } });
 it('refuses draft advances, customer-supplied amounts and unrelated employee access',async () => {
  expect((await call(sales,'payment-link',{ quotationId:quote })).status).toBe(409);
  await pool.execute("UPDATE quotations SET status='approved' WHERE id=?",[quote]);
  expect((await call(sales,'payment-link',{ quotationId:quote,amount:1 })).status).toBe(400);
  expect((await call(outside,'payment-link',{ quotationId:quote })).status).toBe(404);
  expect((await call(exec,'payment-link',{ quotationId:quote })).status).toBe(403);
 });
 it('concurrent requests create one server-priced advance link and one email',async () => {
  const results=await Promise.all([call(sales,'payment-link',{ quotationId:quote }),call(sales,'payment-link',{ quotationId:quote })]);
  expect(results.map((r) => r.status)).toEqual([200,200]);expect(results[0].body.url).toBe(results[1].body.url);
  request=results[0].body.requestId;linkToken=new URL(results[0].body.url).pathname.split('/').pop() ?? '';
  const r=await pub('read',{ token:linkToken });expect(r.body.amount).toBe(590);
  expect(r.body.quotation_id).toBeUndefined();expect(r.body.assigned_to).toBeUndefined();
  const [links]=await pool.query<mysql.RowDataPacket[]>('SELECT TIMESTAMPDIFF(HOUR,created_at,expires_at) hours FROM hostinger_payment_links');expect(Number(links[0].hours)).toBe(48);
  const [jobs]=await pool.query<mysql.RowDataPacket[]>("SELECT COUNT(*) n FROM hostinger_lead_email_jobs WHERE event_key LIKE 'payment:%:link'");expect(Number(jobs[0].n)).toBe(1);
 });
 it('enforces same-origin, online proof and file signatures, and refuses early confirmation',async () => {
  expect((await pub('submit',{ token:linkToken,method:'cash' },'https://unrelated.invalid')).status).toBe(403);
  expect((await pub('submit',{ token:linkToken,method:'online' })).status).toBe(400);
  expect((await pub('submit',{ token:linkToken,method:'online',proof:{ base64:Buffer.from('not png').toString('base64'),contentType:'image/png' } })).status).toBe(400);
  expect((await call(head,'decide-payment',{ requestId:request,decision:'confirm' })).status).toBe(400);
  const [rows]=await pool.query<mysql.RowDataPacket[]>('SELECT COUNT(*) n FROM projects');expect(Number(rows[0].n)).toBe(0);
 });
 it('persists proof privately and prohibits delivery and unrelated finance reads',async () => {
  const proof={ base64:Buffer.from('%PDF-1.4\nSynthetic proof').toString('base64'),contentType:'application/pdf',fileName:'payment.pdf' };
  expect((await pub('submit',{ token:linkToken,method:'online',proof,note:'Synthetic reference' })).status).toBe(200);
  expect((await pub('read',{ token:linkToken })).body.hasProof).toBe(true);
  expect((await call(delivery,'payments')).status).toBe(403);
  expect((await call(other,'payment-proof',{ requestId:request })).status).toBe(403);
  expect((await call(head,'payment-proof',{ requestId:request })).body.file.name).toBe('payment.pdf');
  expect((await call(salesHead,'payments')).body.payments[0].amount).toBe('590.0000000000');
  expect((await call(salesHead,'decide-payment',{ requestId:request,decision:'confirm' })).status).toBe(403);
 });
 it('limits assignment to Finance and forwarding to the current holder downline',async () => {
  expect((await call(head,'assign-payment',{ requestId:request,assignedTo:delivery })).status).toBe(403);
  expect((await call(head,'assign-payment',{ requestId:request,assignedTo:exec })).status).toBe(200);
  expect((await call(exec,'assign-payment',{ requestId:request,assignedTo:other })).status).toBe(403);
  expect((await call(other,'decide-payment',{ requestId:request,decision:'confirm' })).status).toBe(403);
 });
 it('atomically confirms once, creates one design project/stage/receipt, and qualifies the lead',async () => {
  const results=await Promise.all([call(exec,'decide-payment',{ requestId:request,decision:'confirm' }),call(exec,'decide-payment',{ requestId:request,decision:'confirm' })]);
  expect(results.map((r) => r.status)).toEqual([200,200]);expect(results[0].body.projectId).toBe(results[1].body.projectId);project=results[0].body.projectId;
  const [projects]=await pool.query<mysql.RowDataPacket[]>('SELECT * FROM projects');expect(projects.length).toBe(1);expect(projects[0].parent_project_id).toBeNull();expect(projects[0].advance_paid).toBe('590.0000000000');
  const [stages]=await pool.query<mysql.RowDataPacket[]>('SELECT * FROM project_payments');expect(stages.length).toBe(1);expect(stages[0].amount).toBe('590.0000000000');stage=stages[0].id;
  const [receipts]=await pool.query<mysql.RowDataPacket[]>('SELECT * FROM receipts');expect(receipts.length).toBe(1);expect(receipts[0].receipt_no).toMatch(/^IHE\//);
  const [leads]=await pool.query<mysql.RowDataPacket[]>('SELECT status FROM leads');expect(leads[0].status).toBe('qualified');
  const [events]=await pool.query<mysql.RowDataPacket[]>('SELECT project_id FROM payment_events WHERE payment_request_id=?',[request]);expect(events.every((r) => r.project_id===project)).toBe(true);
  const completed=results.find((r) => !r.body.alreadyPaid);expect(completed.body.customerAccess).toEqual({ invited:true,ready:false });
  const [invites]=await pool.query<mysql.RowDataPacket[]>("SELECT recipient,subject,body FROM hostinger_lead_email_jobs WHERE event_key LIKE 'customer:%:invite:%'");expect(invites).toHaveLength(1);
  expect(invites[0].recipient).toBe('customer@example.invalid');expect(invites[0].subject).toBe('Your project login — Interior Home Expert');
  expect(invites[0].body).toContain('Login email: customer@example.invalid');expect(invites[0].body).toContain('/customer-setup/');
 });
 it('reads a confirmed GST receipt without internal identities or private billing fields',async () => {
  await pool.execute('INSERT INTO app_settings (`key`,value) VALUES (?,?)',['company_billing',JSON.stringify({ company_name:'Synthetic company',secret:'never return' })]);
  const r=await pub('receipt',{ token:linkToken });expect(r.status).toBe(200);expect(r.body.amount).toBe(590);expect(r.body.taxable_amount).toBe(500);expect(r.body.gst_amount).toBe(90);expect(r.body.company.secret).toBeUndefined();expect(r.body.project_id).toBeUndefined();
  expect((await pub('submit',{ token:linkToken,method:'cash' })).status).toBe(409);
 });
 it('rejects with mandatory reason, accepts resubmission, and settles exactly the linked stage',async () => {
  const link=await call(head,'payment-link',{ quotationId:quote,stageId:stage });expect(link.status).toBe(200);
  const t=new URL(link.body.url).pathname.split('/').pop(),id=link.body.requestId;
  await pub('submit',{ token:t,method:'cash' });
  expect((await call(head,'decide-payment',{ requestId:id,decision:'reject' })).status).toBe(400);
  expect((await call(head,'decide-payment',{ requestId:id,decision:'reject',notes:'Not received' })).status).toBe(200);
  expect((await pub('read',{ token:t })).body.financeNote).toBe('Not received');
  await pub('submit',{ token:t,method:'cash',note:'Received now' });
  expect((await call(head,'decide-payment',{ requestId:id,decision:'confirm' })).body.projectId).toBe(project);
  const [stages]=await pool.query<mysql.RowDataPacket[]>('SELECT status FROM project_payments WHERE id=?',[stage]);expect(stages[0].status).toBe('paid');
  expect((await call(head,'payment-link',{ quotationId:quote,stageId:stage })).status).toBe(409);
 });
 it('rejects expired and superseded unpaid links',async () => {
  await pool.execute("UPDATE leads SET status='interested' WHERE id=?",[lead]);
  const q=(await call(sales,'save-quotation-draft',input)).body.quotation.id;await pool.execute("UPDATE quotations SET status='approved' WHERE id=?",[q]);
  const link=await call(sales,'payment-link',{ quotationId:q }),t=new URL(link.body.url).pathname.split('/').pop();
  await pool.execute('UPDATE hostinger_payment_links SET expires_at=? WHERE payment_request_id=?',['2020-01-01',link.body.requestId]);
  expect((await pub('read',{ token:t })).status).toBe(404);
  await pool.execute('UPDATE hostinger_payment_links SET expires_at=TIMESTAMPADD(HOUR,48,UTC_TIMESTAMP(6)) WHERE payment_request_id=?',[link.body.requestId]);
  await pool.execute('UPDATE quotations SET superseded_at=UTC_TIMESTAMP(6) WHERE id=?',[q]);
  expect((await pub('submit',{ token:t,method:'cash' })).status).toBe(404);
 });
 it('rolls back project, quote, lead and request when receipt persistence fails',async () => {
  const q=(await call(sales,'save-quotation-draft',input)).body.quotation.id;
  await pool.execute("UPDATE quotations SET status='approved' WHERE id=?",[q]);
  const l=await call(sales,'payment-link',{ quotationId:q }),t=new URL(l.body.url).pathname.split('/').pop(),id=l.body.requestId;
  await pub('submit',{ token:t,method:'cash' });
  await pool.query("CREATE TRIGGER synthetic_receipt_failure BEFORE INSERT ON receipts FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'synthetic failure'");
  try { expect((await call(head,'decide-payment',{ requestId:id,decision:'confirm' })).status).toBe(500); }
  finally { await pool.query('DROP TRIGGER synthetic_receipt_failure'); }
  const [projects]=await pool.query<mysql.RowDataPacket[]>('SELECT id FROM projects WHERE quotation_id=?',[q]);expect(projects).toHaveLength(0);
  const [quotes]=await pool.query<mysql.RowDataPacket[]>('SELECT status FROM quotations WHERE id=?',[q]);expect(quotes[0].status).toBe('approved');
  const [requests]=await pool.query<mysql.RowDataPacket[]>('SELECT status,confirmed_at FROM payment_requests WHERE id=?',[id]);expect(requests[0].status).toBe('pending');expect(requests[0].confirmed_at).toBeNull();
  const [leads]=await pool.query<mysql.RowDataPacket[]>('SELECT status FROM leads WHERE id=?',[lead]);expect(leads[0].status).toBe('interested');
 });
 it('creates a distinct execution child only after handover approval, with all money linked to that child',async () => {
  const q=(await call(sales,'save-quotation-draft',{ ...input,purpose:'Execution' })).body.quotation.id;
  await pool.execute("UPDATE quotations SET status='approved',project_id=? WHERE id=?",[project,q]);
  const l=await call(sales,'payment-link',{ quotationId:q }), t=new URL(l.body.url).pathname.split('/').pop(), id=l.body.requestId;
  await pub('submit',{ token:t,method:'cash' });
  expect((await call(head,'decide-payment',{ requestId:id,decision:'confirm' })).status).toBe(409);
  await pool.execute("INSERT INTO project_handovers (id,project_id,requested_by,status,file_path,file_name) VALUES (?,?,?,'approved_execution','synthetic','synthetic.pdf')",[randomUUID(),project,sales]);
  const results=await Promise.all([call(head,'decide-payment',{ requestId:id,decision:'confirm' }),call(head,'decide-payment',{ requestId:id,decision:'confirm' })]);
  expect(results.map((r) => r.status)).toEqual([200,200]);const child=results[0].body.projectId;expect(child).not.toBe(project);expect(results[1].body.projectId).toBe(child);
  const [children]=await pool.query<mysql.RowDataPacket[]>('SELECT * FROM projects WHERE quotation_id=?',[q]);expect(children.length).toBe(1);expect(children[0].parent_project_id).toBe(project);expect(children[0].awaiting_construction_head).toBe(1);expect(children[0].owner_id).toBeNull();
  const [events]=await pool.query<mysql.RowDataPacket[]>('SELECT project_id FROM payment_events WHERE quotation_id=?',[q]);expect(events.every((r) => r.project_id===child)).toBe(true);
  const [stages]=await pool.query<mysql.RowDataPacket[]>('SELECT project_id,amount FROM project_payments WHERE project_id=?',[child]);expect(stages.length).toBe(1);expect(stages[0].amount).toBe('590.0000000000');
 });
});