import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';

const socketPath = process.env.HOSTINGER_TEST_SOCKET;
const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40, 1)]).toString('base64');
describe.skipIf(!socketPath)('Hostinger customer issues, approvals, SLA, reconciliation, team and settings on isolated MySQL', () => {
  let pool: mysql.Pool, handler: (r: Request) => Promise<Response>;
  const origin = 'https://crm.example.invalid';
  const admin = randomUUID(), salesHead = randomUUID(), rep = randomUUID(), finance = randomUUID(), member = randomUUID(), outsider = randomUUID(), customer = randomUUID(), otherCustomer = randomUUID();
  const salesDept = randomUUID(), lead = randomUUID(), otherLead = randomUUID(), project = randomUUID(), otherProject = randomUUID(), quote = randomUUID();
  const tokens = new Map<string, string>();
  async function call(id: string, action: string, data?: unknown, headers: Record<string, string> = {}) {
    const res = await handler(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin, cookie: `__Host-crm_session=${tokens.get(id)}`, ...headers }, body: JSON.stringify(data === undefined ? { action } : { action, data }) }));
    return { status: res.status, body: await res.json() };
  }
  const upload = { 'x-crm-upload': 'escalation' };
  // Payment settings are saved with the QR upload header; without it the request is refused.
  const qrUpload = { 'x-crm-upload': 'payment-qr' };
  beforeAll(async () => {
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('CREATE DATABASE ops_test'); await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'ops_test', multipleStatements: true, timezone: 'Z', dateStrings: true });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/lead-support-schema.sql', 'mysql/quotation-schema.sql', 'mysql/hr-schema.sql', 'mysql/escalation-schema.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    await pool.execute("INSERT INTO departments (id,name,head_id) VALUES (?,'Sales',?)", [salesDept, salesHead]);
    const people: [string, string, string | null, string | null][] = [[admin, 'super_admin', null, null], [salesHead, 'sales_head', salesDept, null], [rep, 'sales_executive', salesDept, salesHead], [finance, 'finance_head', null, null], [member, 'team_member', null, null], [outsider, 'team_member', null, null], [customer, 'customer', null, null], [otherCustomer, 'customer', null, null]];
    for (const [id, role, dept, mgr] of people) {
      await pool.execute('INSERT INTO profiles (id,email,full_name,phone,is_active,joined_on,department_id,manager_id) VALUES (?,?,?,?,1,?,?,?)', [id, `${id}@example.invalid`, role, '+919800000001', '2026-01-01', dept, mgr]);
      await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)', [randomUUID(), id, role]);
      await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?,?,UTC_TIMESTAMP(6))', [id, `${id}@example.invalid`]);
      const s = createSession(); tokens.set(id, s.token); await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)', [s.tokenHash, id, s.expiresAt]);
    }
    await pool.execute("INSERT INTO leads (id,user_id,assigned_to,name,status,project_type) VALUES (?,?,?,'Asha','qualified','full_home'),(?,?,?,'Other','qualified','full_home')", [lead, rep, rep, otherLead, rep, rep]);
    await pool.execute("INSERT INTO projects (id,name,lead_id,services,total_amount,advance_paid,status,customer_name,customer_user_id,end_date) VALUES (?,'Asha Home',?,'[]',10000,2000,'in_progress','Asha',?,'2026-01-31'),(?,'Other Home',?,'[]',5000,0,'in_progress','Other',?,NULL)", [project, lead, customer, otherProject, otherLead, otherCustomer]);
    await pool.execute('INSERT INTO project_members (id,project_id,user_id) VALUES (?,?,?)', [randomUUID(), project, member]);
    await pool.execute("INSERT INTO quotations (id,lead_id,quote_number,customer_name,status,version,public_token,sent_at,advance_amount,apons,discount_amount,discount_percent,gst_amount,gst_enabled,mrp,rate_per_sqft,subtotal,tax_percent,total_amount) VALUES (?,?,'Q-100','Asha','sent',1,?,DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 4 DAY),0,0,0,0,0,0,0,1200,100000,0,100000)", [quote, lead, randomUUID()]);
    await pool.execute("INSERT INTO hostinger_quotation_reviews (quotation_id,requested_by,reviewer_id,status,gst_required,discount_required,updated_at) VALUES (?,?,?,'pending',1,0,DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 2 DAY))", [quote, rep, salesHead]);
    handler = createAccountHandler({ pool, origin, consumeRateLimit: async () => true });
  });
  afterAll(async () => { if (pool) { await pool.query('DROP DATABASE ops_test'); await pool.end(); } });

  it('customer issues: only the project customer raises; project team resolves; only the raiser confirms or reopens', async () => {
    expect((await call(member, 'raise-escalation', { projectId: project, title: 'Leaking tap' }, upload)).status).toBe(403);
    expect((await call(customer, 'raise-escalation', { projectId: otherProject, title: 'Not my home' }, upload)).status).toBe(404);
    expect((await call(customer, 'raise-escalation', { projectId: project, title: 'Leaking tap', details: 'Kitchen', files: [{ base64: Buffer.from('not an image at all, really').toString('base64'), contentType: 'image/png' }] }, upload)).status).toBe(400);
    const raised = await call(customer, 'raise-escalation', { projectId: project, title: 'Leaking tap', details: 'Kitchen', files: [{ base64: png, contentType: 'image/png', fileName: 'tap.png' }] }, upload);
    expect(raised.status).toBe(201);
    const id = raised.body.id;
    expect((await call(member, 'escalations')).body.map((e: { id: string }) => e.id)).toEqual([id]);
    expect((await call(outsider, 'escalations')).body).toHaveLength(0);
    expect((await call(otherCustomer, 'escalations')).body).toHaveLength(0);
    const [file] = (await call(customer, 'escalations', { projectId: project })).body[0].attachments;
    expect((await call(customer, 'escalation-file', { id: file.fileId })).body.file.data).toBe(png);
    expect((await call(otherCustomer, 'escalation-file', { id: file.fileId })).status).toBe(404);
    expect((await call(customer, 'resolve-escalation', { escalationId: id })).status).toBe(403);
    expect((await call(outsider, 'resolve-escalation', { escalationId: id })).status).toBe(404);
    expect((await call(member, 'confirm-escalation', { escalationId: id, ok: true })).status).toBe(403);
    expect((await call(customer, 'confirm-escalation', { escalationId: id, ok: true })).status).toBe(409);
    expect((await call(member, 'resolve-escalation', { escalationId: id, note: 'Washer replaced' })).status).toBe(200);
    expect((await call(customer, 'confirm-escalation', { escalationId: id, ok: false, feedback: 'Still drips' })).body.status).toBe('open');
    await call(member, 'resolve-escalation', { escalationId: id, note: 'Tap replaced' });
    expect((await call(customer, 'confirm-escalation', { escalationId: id, ok: true })).body.status).toBe('closed');
    expect((await call(member, 'resolve-escalation', { escalationId: id })).status).toBe(409);
    const actions = (await call(customer, 'escalation-events', { escalationId: id })).body.map((e: { action: string }) => e.action);
    expect(actions).toContain('closed_by_customer');
    expect(actions).toContain('reopened_by_customer');
    const [n] = await pool.query<mysql.RowDataPacket[]>('SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND link = ?', [member, '/escalations']);
    expect(Number(n[0]?.c)).toBe(1);
  });

  it('approvals inbox shows pending quotation reviews only to the assigned reviewer and Super Admin', async () => {
    const head = (await call(salesHead, 'my-approvals')).body;
    expect(head).toHaveLength(1);
    expect(head[0].kind).toBe('gst');
    expect((await call(rep, 'my-approvals')).body).toHaveLength(0);
    expect((await call(admin, 'my-approvals')).body).toHaveLength(1);
  });

  it('SLA board: heads only, each head sees only their own group', async () => {
    expect((await call(rep, 'sla-board')).status).toBe(403);
    const all = (await call(admin, 'sla-board')).body.items.map((i: { kind: string }) => i.kind);
    expect(all).toEqual(expect.arrayContaining(['quotation', 'approval', 'project']));
    const sales = (await call(salesHead, 'sla-board')).body.items.map((i: { kind: string }) => i.kind);
    expect(sales).toContain('quotation');
    expect(sales).not.toContain('project');
    expect((await call(finance, 'sla-board')).body.items.map((i: { kind: string }) => i.kind)).not.toContain('quotation');
  });

  it('reconciliation is finance only', async () => {
    expect((await call(rep, 'reconciliation')).status).toBe(403);
    const r = await call(finance, 'reconciliation');
    expect(r.status).toBe(200);
    expect(r.body.rows.length).toBe(2);
  });

  it('manager reassignment stays inside the team and refuses loops', async () => {
    expect((await call(rep, 'reassign-manager', { userId: outsider, managerId: rep })).status).toBe(403);
    expect((await call(salesHead, 'reassign-manager', { userId: salesHead, managerId: null })).status).toBe(403);
    expect((await call(admin, 'reassign-manager', { userId: salesHead, managerId: rep })).status).toBe(403);
    expect((await call(salesHead, 'reassign-manager', { userId: rep, managerId: null })).status).toBe(200);
    const [p] = await pool.query<mysql.RowDataPacket[]>('SELECT manager_id FROM profiles WHERE id = ?', [rep]);
    expect(p[0]?.manager_id).toBeNull();
  });

  it('company, service and payment settings: staff read, only Super Admin saves, QR must be a real image', async () => {
    expect((await call(rep, 'save-company-settings', { ratePerSqft: 1500, terms: [] })).status).toBe(403);
    expect((await call(admin, 'save-company-settings', { ratePerSqft: 1500, companyName: 'Interior Home Expert', terms: ['50% advance', ' '] })).status).toBe(200);
    const s = (await call(rep, 'company-settings')).body;
    expect(s.ratePerSqft).toBe(1500);
    expect(s.terms).toEqual(['50% advance']);
    expect(s.billing.company_name).toBe('Interior Home Expert');
    expect((await call(admin, 'save-service-setting', { kind: 'deliverables', service: 'design', items: ['3D views'] })).status).toBe(200);
    expect((await call(rep, 'company-settings')).body.serviceDeliverables.design).toEqual(['3D views']);
    expect((await call(admin, 'save-payment-settings', { upiId: 'ihe@upi', qr: { base64: Buffer.from('fake').toString('base64'), contentType: 'image/png' } }, qrUpload)).status).toBe(400);
    expect((await call(rep, 'save-payment-settings', { upiId: 'x@upi' }, qrUpload)).status).toBe(403);
    expect((await call(admin, 'save-payment-settings', { upiId: 'ihe@upi', instructions: 'Share UTR', qr: { base64: png, contentType: 'image/png' } }, qrUpload)).status).toBe(200);
    const pay = (await call(finance, 'payment-settings')).body;
    expect(pay.upiId).toBe('ihe@upi');
    expect(pay.qrUrl).toBe(`data:image/png;base64,${png}`);
  });
});
