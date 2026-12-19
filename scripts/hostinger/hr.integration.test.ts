import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';
import { createEmailDispatcher } from '../../deploy/hostinger/mysql/email-dispatcher.mjs';

const socketPath = process.env.HOSTINGER_TEST_SOCKET;
describe.skipIf(!socketPath)('Hostinger HR, team, permission and refund rules on isolated MySQL', () => {
  let pool: mysql.Pool, handler: (r: Request) => Promise<Response>;
  const origin = 'https://crm.example.invalid';
  const admin = randomUUID(), hrExec = randomUUID(), hrHead = randomUUID(), head = randomUUID(), rep = randomUUID(), outsider = randomUUID(), finance = randomUUID();
  const sales = randomUUID(), other = randomUUID();
  const tokens = new Map<string, string>();
  async function call(id: string | null, action: string, data?: unknown, headers: Record<string, string> = {}) {
    const cookie = id ? `__Host-crm_session=${tokens.get(id)}` : '';
    const res = await handler(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin, cookie, ...headers }, body: JSON.stringify(data === undefined ? { action } : { action, data }) }));
    return { status: res.status, body: await res.json() };
  }
  beforeAll(async () => {
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('CREATE DATABASE hr_test'); await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'hr_test', multipleStatements: true, timezone: 'Z', dateStrings: true });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/lead-support-schema.sql', 'mysql/hr-schema.sql', 'mysql/salary-details-schema.sql', 'mysql/hr-share-schema.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    await pool.execute("INSERT INTO departments (id,name,head_id) VALUES (?,'Sales',?),(?,'Design',NULL)", [sales, head, other]);
    const people: [string, string, string | null, string | null][] = [[admin, 'super_admin', null, null], [hrExec, 'hr_executive', null, null], [hrHead, 'hr_head', null, null], [head, 'sales_head', sales, null], [rep, 'sales_executive', sales, head], [outsider, 'team_member', other, null], [finance, 'finance_head', null, null]];
    for (const [id, role, dept, mgr] of people) {
      await pool.execute('INSERT INTO profiles (id,email,full_name,phone,is_active,joined_on,department_id,manager_id) VALUES (?,?,?,?,1,?,?,?)', [id, `${id}@example.invalid`, role, '+919800000001', '2026-01-01', dept, mgr]);
      await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)', [randomUUID(), id, role]);
      await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?,?,UTC_TIMESTAMP(6))', [id, `${id}@example.invalid`]);
      const s = createSession(); tokens.set(id, s.token); await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)', [s.tokenHash, id, s.expiresAt]);
    }
    handler = createAccountHandler({ pool, origin, consumeRateLimit: async () => true });
  });
  afterAll(async () => { if (pool) { await pool.query('DROP DATABASE hr_test'); await pool.end(); } });

  it('leave: employee applies, own head decides, the employee cannot approve own leave, outsiders cannot see it', async () => {
    expect((await call(rep, 'apply-leave', { leave_type: 'casual', start_date: '2026-11-20', end_date: '2026-11-21', reason: 'Family' })).status).toBe(201);
    const mine = (await call(rep, 'leaves')).body.leaves;
    expect(mine).toHaveLength(1);
    expect((await call(outsider, 'leaves')).body.leaves).toHaveLength(0);
    expect((await call(rep, 'decide-leave', { id: mine[0].id, status: 'approved', note: null })).status).toBe(403);
    expect((await call(outsider, 'decide-leave', { id: mine[0].id, status: 'approved', note: null })).status).toBe(403);
    expect((await call(head, 'decide-leave', { id: mine[0].id, status: 'approved', note: 'OK' })).status).toBe(200);
    expect((await call(rep, 'leaves')).body.leaves[0].status).toBe('approved');
    expect((await call(rep, 'cancel-leave', { id: mine[0].id })).status).toBe(409);
    const [n] = await pool.query<mysql.RowDataPacket[]>('SELECT title FROM notifications WHERE user_id = ?', [rep]);
    expect(n.map((r) => r.title)).toContain('Leave request approved');
  });

  it('dispatches persisted HR leave approval mail without an external scheduler and does not resend it', async () => {
    const delivered: string[] = [];
    const dispatcher = createEmailDispatcher(pool, async (job: { event_key: string }) => { delivered.push(job.event_key); });
    try {
      await dispatcher.wake();
      const [jobs] = await pool.query<mysql.RowDataPacket[]>("SELECT event_key,status,attempts FROM hostinger_lead_email_jobs WHERE recipient=? AND subject='Leave request approved'", [`${rep}@example.invalid`]);
      const job = jobs[0];
      expect(job).toBeDefined();
      if (!job) throw new Error('Expected the persisted HR approval email');
      expect(job['status']).toBe('sent');
      expect(Number(job['attempts'])).toBe(1);
      expect(delivered).toContain(job['event_key']);
      const count = delivered.length;
      await dispatcher.wake();
      expect(delivered.length).toBe(count);
    } finally { dispatcher.stop(); }
  });

  it('attendance: punch in/out, head approves month, approved day is locked for the employee, paid days count', async () => {
    expect((await call(rep, 'punch', { kind: 'out' })).status).toBe(409);
    expect((await call(rep, 'punch', { kind: 'in' })).status).toBe(200);
    expect((await call(rep, 'punch', { kind: 'in' })).status).toBe(409);
    await call(rep, 'mark-attendance', { user_id: rep, work_date: '2026-10-05', status: 'present', check_in: '09:30', check_out: '18:00', notes: null });
    await call(rep, 'mark-attendance', { user_id: rep, work_date: '2026-10-06', status: 'half_day', check_in: null, check_out: null, notes: null });
    expect((await call(outsider, 'mark-attendance', { user_id: rep, work_date: '2026-10-07', status: 'present', check_in: null, check_out: null, notes: null })).status).toBe(403);
    expect((await call(rep, 'approve-attendance', { userId: rep, month: '2026-10-01' })).status).toBe(403);
    expect((await call(head, 'approve-attendance', { userId: rep, month: '2026-10-01' })).body.approved).toBe(2);
    expect((await call(rep, 'mark-attendance', { user_id: rep, work_date: '2026-10-05', status: 'absent', check_in: null, check_out: null, notes: null })).status).toBe(409);
    expect((await call(rep, 'paid-days', { userId: rep, month: '2026-10-01' })).body.days).toBe(1.5);
    expect((await call(outsider, 'paid-days', { userId: rep, month: '2026-10-01' })).status).toBe(403);
    expect((await call(outsider, 'attendance', { month: '2026-10-01' })).body.attendance).toHaveLength(0);
  });

  it('salary: only HR writes and only the HR Head finalises; the employee reads their own shared slip, a team head and outsiders read none', async () => {
    const slip = { user_id: rep, period_month: '2026-10-01', basic: 30000, hra: 10000, allowances: 2000, deductions: 500, days_paid: 1.5, status: 'finalised', notes: null };
    expect((await call(head, 'save-salary-slip', slip)).status).toBe(403);
    // Closing a slip is the HR Head's review; an HR Executive prepares drafts.
    expect((await call(hrExec, 'save-salary-slip', slip)).status).toBe(403);
    expect((await call(hrExec, 'save-salary-slip', { ...slip, status: 'draft' })).status).toBe(200);
    expect((await call(hrExec, 'save-salary-slip', { ...slip, status: 'draft', basic: 31000 })).status).toBe(200);
    expect((await call(hrHead, 'save-salary-slip', { ...slip, basic: 31000 })).status).toBe(200);
    expect((await call(hrExec, 'save-salary-slip', { ...slip, status: 'draft', basic: 1 })).status).toBe(403);
    // The employee sees their own slip only after HR shares it.
    expect((await call(rep, 'salary-slips', { month: '2026-10-01' })).body.slips).toHaveLength(0);
    const saved = (await call(hrExec, 'salary-slips', { month: '2026-10-01' })).body.slips;
    expect(saved).toHaveLength(1);
    expect((await call(rep, 'set-hr-share', { kind: 'salary', id: saved[0].id, shared: true })).status).toBe(403);
    expect((await call(hrExec, 'set-hr-share', { kind: 'salary', id: saved[0].id, shared: true })).status).toBe(200);
    const own = (await call(rep, 'salary-slips', { month: '2026-10-01' })).body.slips;
    expect(own).toHaveLength(1);
    expect(own[0].basic).toBe(31000);
    // Salary is confidential: the employee's own head does not see it.
    expect((await call(head, 'salary-slips', { month: '2026-10-01' })).body.slips).toHaveLength(0);
    expect((await call(outsider, 'salary-slips', { month: '2026-10-01' })).body.slips).toHaveLength(0);
  });

  it('reviews and targets: head can set for the team but not for self', async () => {
    expect((await call(head, 'save-review', { user_id: rep, period_month: '2026-10-01', rating: 4, goals_met: 80, strengths: null, improvements: null, comments: null })).status).toBe(200);
    expect((await call(head, 'save-review', { user_id: head, period_month: '2026-10-01', rating: 5, goals_met: 100, strengths: null, improvements: null, comments: null })).status).toBe(403);
    expect((await call(head, 'set-target', { user_id: rep, period_month: '2026-11-01', revenue_target: 500000, lead_target: 20 })).status).toBe(200);
    expect((await call(head, 'set-target', { user_id: head, period_month: '2026-11-01', revenue_target: 1, lead_target: 1 })).status).toBe(403);
    expect((await call(rep, 'targets', { month: '2026-11-01' })).body.targets[0].revenue_target).toBe(500000);
  });

  it('cash payslip has optional fields and snapshots the real employee ID instead of a supplied ID', async () => {
    await pool.execute('UPDATE profiles SET employee_code=? WHERE id=?', ['IHE-104', rep]);
    const details = { payment_method: 'cash', employee_code: 'FORGED-ID', fields: [], earnings: [{ label: 'BASIC', amount: 26560 }], deductions: [] };
    expect((await call(hrExec, 'save-salary-slip', { user_id: rep, period_month: '2026-08-01', details })).status).toBe(200);
    const cash = (await call(hrExec, 'salary-slips', { month: '2026-08-01' })).body.slips;
    expect((await call(hrExec, 'set-hr-share', { kind: 'salary', id: cash[0].id, shared: true })).status).toBe(200);
    const result = (await call(rep, 'salary-slips', { month: '2026-08-01' })).body.slips;
    expect(result).toHaveLength(1);
    expect(result[0].details.employee_code).toBe('IHE-104');
    expect(result[0].details.fields).toEqual([]);
    expect(result[0].details.payment_method).toBe('cash');
    expect(result[0].basic).toBe(26560);
    expect(result[0].deductions).toBe(0);
  });

  it('permissions: head grants to own team only; non-admins cannot change roles or their own hierarchy', async () => {
    expect((await call(head, 'grant-permission', { user_id: rep, module: 'audit', action: 'view', expires_at: null, note: null })).status).toBe(200);
    expect((await call(head, 'grant-permission', { user_id: outsider, module: 'audit', action: 'view', expires_at: null, note: null })).status).toBe(403);
    expect((await call(rep, 'my-permissions')).body.permissions.map((p: { module: string }) => p.module)).toEqual(['audit']);
    expect((await call(head, 'set-roles', { userId: rep, roles: ['super_admin'] })).status).toBe(403);
    expect((await call(rep, 'update-employee', { id: rep, changes: { manager_id: null } })).status).toBe(403);
    expect((await call(rep, 'update-employee', { id: rep, changes: { full_name: 'Rep Renamed' } })).status).toBe(200);
    expect((await call(admin, 'set-roles', { userId: rep, roles: ['sales_executive', 'team_member'] })).status).toBe(200);
  });

  it('refunds: project team cannot raise without a project, finance head decides once', async () => {
    expect((await call(rep, 'create-refund', { project_id: null, payment_request_id: null, amount: 1000, reason: null })).status).toBe(403);
    expect((await call(finance, 'create-refund', { project_id: null, payment_request_id: null, amount: 1000, reason: 'Overpaid' })).status).toBe(201);
    const [r] = (await call(finance, 'refunds')).body.refunds;
    expect((await call(rep, 'refunds')).body.refunds).toHaveLength(0);
    expect((await call(head, 'decide-refund', { id: r.id, status: 'approved', note: null, reference: null })).status).toBe(403);
    expect((await call(finance, 'decide-refund', { id: r.id, status: 'processed', note: null, reference: null })).status).toBe(409);
    expect((await call(finance, 'decide-refund', { id: r.id, status: 'approved', note: null, reference: null })).status).toBe(200);
    expect((await call(finance, 'decide-refund', { id: r.id, status: 'processed', note: null, reference: 'UTR123' })).status).toBe(200);
  });

  it('employee documents: HR uploads, the employee downloads own file, others cannot', async () => {
    const pdf = Buffer.from('%PDF-1.4 id').toString('base64');
    const doc = { user_id: rep, title: 'PAN card', doc_type: 'pan', fileName: 'pan.pdf', mime: 'application/pdf', data: pdf };
    expect((await call(head, 'upload-employee-document', doc, { 'x-crm-upload': 'employee-document' })).status).toBe(403);
    expect((await call(hrExec, 'upload-employee-document', { ...doc, data: Buffer.from('not a pdf').toString('base64') }, { 'x-crm-upload': 'employee-document' })).status).toBe(400);
    expect((await call(hrExec, 'upload-employee-document', doc)).status).toBe(400);
    expect((await call(hrExec, 'upload-employee-document', doc, { 'x-crm-upload': 'employee-document' })).status).toBe(201);
    const [d] = (await call(rep, 'employee-documents')).body.documents;
    expect(Buffer.from((await call(rep, 'employee-document-file', { id: d.storage_path })).body.file.data, 'base64').toString()).toBe('%PDF-1.4 id');
    expect((await call(head, 'employee-document-file', { id: d.storage_path })).status).toBe(404);
    expect((await call(outsider, 'employee-documents', { userId: rep })).status).toBe(403);
  });

  it('Sales allows Head → Manager → Executive, not Executive → Head; teams in use cannot be deleted', async () => {
    const h = await call(hrHead, 'save-designation', { title: 'Sales Head', level: null, department_id: sales, description: null, is_head: true, reports_to_designation_id: null, default_role: 'sales_head' });
    expect(h.status).toBe(200);
    const manager = await call(hrHead, 'save-designation', { title: 'Sales Manager', department_id: sales, reports_to_designation_id: h.body.id, default_role: 'sales_executive' });
    expect(manager.status).toBe(200);
    expect((await call(hrHead, 'save-designation', { title: 'Sales Executive', department_id: sales, reports_to_designation_id: manager.body.id, default_role: 'sales_executive' })).status).toBe(200);
    expect((await call(hrHead, 'save-designation', { title: 'Sales Executive', department_id: sales, reports_to_designation_id: h.body.id, default_role: 'sales_executive' })).status).toBe(400);
    expect((await call(hrHead, 'save-designation', { title: 'Second Head', level: null, department_id: sales, description: null, is_head: true, reports_to_designation_id: null, default_role: 'sales_head' })).status).toBe(409);
    expect((await call(rep, 'save-designation', { title: 'X', level: null, department_id: null, description: null, is_head: false, reports_to_designation_id: null, default_role: null })).status).toBe(403);
    expect((await call(hrHead, 'delete-department', { id: sales })).status).toBe(409);
  });

  it('only HR Head adds staff and changes teams/designations; HR Executive cannot use alternate hierarchy paths', async () => {
    const employee = { email: 'new-staff@example.invalid', password: 'test-password-123', fullName: 'New staff', phone: '9876543210', personalPhone: '9876543211' };
    expect((await call(hrExec, 'create-employee', employee)).status).toBe(403);
    const created = await call(hrHead, 'create-employee', employee);
    expect(created.status).toBe(201);
    const userId = created.body.userId;
    expect((await call(hrExec, 'assign-position', { userId, departmentId: sales, designationId: null })).status).toBe(403);
    expect((await call(hrHead, 'assign-position', { userId, departmentId: sales, designationId: null })).status).toBe(200);
    expect((await call(hrExec, 'update-employee', { id: userId, changes: { department_id: other } })).status).toBe(403);
    expect((await call(hrExec, 'reassign-manager', { userId, managerId: head })).status).toBe(403);
    expect((await call(hrExec, 'save-department', { name: 'Blocked HR team' })).status).toBe(403);
    expect((await call(hrExec, 'save-designation', { title: 'Blocked HR designation' })).status).toBe(403);
    expect((await call(hrHead, 'save-department', { name: 'HR-created team' })).status).toBe(200);
  });

  it('HR Head replaces the appointed team head; HR Executive cannot, and the earlier head is no longer stored', async () => {
    expect((await call(hrExec, 'save-department', { id: other, head_id: rep })).status).toBe(403);
    expect((await call(hrHead, 'save-department', { id: other, head_id: rep })).status).toBe(200);
    expect((await call(hrHead, 'save-department', { id: other, head_id: head })).status).toBe(200);
    const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT head_id FROM departments WHERE id = ?', [other]);
    expect(rows[0]?.head_id).toBe(head);
    expect((await call(hrHead, 'save-department', { id: other, head_id: null })).status).toBe(200);
  });

  it('HR Executive creates offers and queues only the saved candidate email; repeat clicks do not duplicate delivery', async () => {
    const created = await call(hrExec, 'save-offer', { candidate_name: 'Offer Candidate', candidate_email: 'candidate@example.invalid', annual_ctc: 600000, body: 'Dear Offer Candidate,\n\nYour annual CTC is INR 600,000.' });
    expect(created.status).toBe(200);
    const id = created.body.id;
    expect((await call(hrExec, 'send-offer-email', { id })).status).toBe(503);
    const mailHandler = createAccountHandler({ pool, origin, consumeRateLimit: async () => true, sendEmail: async () => {} });
    async function send(who: string, data: unknown) {
      return mailHandler(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin, cookie: `__Host-crm_session=${tokens.get(who)}` }, body: JSON.stringify({ action: 'send-offer-email', data }) }));
    }
    expect((await send(rep, { id })).status).toBe(403);
    expect((await send(hrExec, { id, email: 'other@example.invalid' })).status).toBe(400);
    expect((await send(hrExec, { id })).status).toBe(200);
    expect((await send(hrExec, { id })).status).toBe(200);
    const [rows] = await pool.query<mysql.RowDataPacket[]>("SELECT recipient,body FROM hostinger_lead_email_jobs WHERE event_key LIKE ?", [`offer-letter:${id}:%`]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.['recipient']).toBe('candidate@example.invalid');
    expect(JSON.parse(rows[0]?.['body'] ?? '{}').letterBody).toBe('Dear Offer Candidate,\n\nYour annual CTC is INR 600,000.');
    expect((await call(hrExec, 'offers')).body.offers.some((offer: { id: string }) => offer.id === id)).toBe(true);
  });

  it('Super Admin can assign the HR Head role to two employees', async () => {
    expect((await call(admin, 'set-roles', { userId: rep, roles: ['hr_head'] })).status).toBe(200);
    expect((await call(admin, 'set-roles', { userId: outsider, roles: ['hr_head'] })).status).toBe(200);
    const [rows] = await pool.query<mysql.RowDataPacket[]>("SELECT COUNT(DISTINCT user_id) n FROM user_roles WHERE user_id IN (?,?) AND role='hr_head'", [rep, outsider]);
    expect(Number(rows[0].n)).toBe(2);
  });
});
