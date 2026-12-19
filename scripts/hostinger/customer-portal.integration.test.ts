import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';

const socketPath = process.env.HOSTINGER_TEST_SOCKET;
describe.skipIf(!socketPath)('Hostinger customer invitation login and portal on isolated MySQL', () => {
  let pool: mysql.Pool, handler: (r: Request) => Promise<Response>;
  const origin = 'https://crm.example.invalid';
  const finance = randomUUID(), sales = randomUUID(), member = randomUUID();
  const head = randomUUID(), manager = randomUUID(), outsider = randomUUID(), designerHead = randomUUID(), constructionHead = randomUUID();
  const lead = randomUUID(), otherLead = randomUUID(), design = randomUUID(), exec = randomUUID(), other = randomUUID(), task = randomUUID();
  const quoteA = randomUUID(), quoteB = randomUUID(), payA = randomUUID(), payB = randomUUID();
  const tokens = new Map<string, string>();
  let customerCookie = '';
  async function call(cookie: string, action: string, data?: unknown) {
    const res = await handler(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin, cookie }, body: JSON.stringify(data === undefined ? { action } : { action, data }) }));
    return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie') };
  }
  const as = (id: string) => `__Host-crm_session=${tokens.get(id)}`;
  async function inviteToken(email: string) {
    const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT body FROM hostinger_lead_email_jobs WHERE recipient=? ORDER BY created_at DESC LIMIT 1', [email]);
    return /customer-setup\/([a-f0-9]{64})/.exec(rows[0].body)![1];
  }
  beforeAll(async () => {
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('CREATE DATABASE customer_portal_test'); await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'customer_portal_test', multipleStatements: true, timezone: 'Z', dateStrings: true });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/lead-support-schema.sql', 'mysql/task-schema.sql', 'mysql/handover-schema.sql', 'mysql/customer-schema.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    for (const [id, role] of [[finance, 'finance_head'], [sales, 'sales_executive'], [member, 'team_member'], [head, 'sales_head'], [manager, 'sales_executive'], [outsider, 'team_member'], [designerHead, 'team_head'], [constructionHead, 'team_head']]) {
      await pool.execute('INSERT INTO profiles (id,email,full_name,phone,is_active,joined_on) VALUES (?,?,?,?,1,?)', [id, `${id}@example.invalid`, `Staff ${role}`, '+919800000001', '2026-11-08']);
      await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)', [randomUUID(), id, role]);
      await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?,?,UTC_TIMESTAMP(6))', [id, `${id}@example.invalid`]);
      const s = createSession(); tokens.set(id, s.token); await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)', [s.tokenHash, id, s.expiresAt]);
    }
    await pool.execute('UPDATE profiles SET manager_id=?,phone=? WHERE id=?', [manager, '+919800000002', sales]);
    await pool.execute('UPDATE profiles SET manager_id=?,phone=?,full_name=? WHERE id=?', [head, '+919800000004', 'Staff Sales Manager', manager]);
    await pool.execute('UPDATE profiles SET phone=?,designation=? WHERE id=?', ['+919800000003', 'Sales Head', head]);
    await pool.execute('UPDATE profiles SET designation=? WHERE id=?', ['Sales Executive', sales]);
    const managerDesignation = randomUUID();
    await pool.execute('INSERT INTO designations (id,title,is_head) VALUES (?,?,0)', [managerDesignation,'Sales Manager']);
    await pool.execute('UPDATE profiles SET designation_id=?,designation=? WHERE id=?', [managerDesignation,'Old designation',manager]);
    const designDepartment = randomUUID(), constructionDepartment = randomUUID();
    await pool.execute('INSERT INTO departments (id,name,head_id) VALUES (?, ?, ?),(?, ?, ?)', [designDepartment,'Design',designerHead,constructionDepartment,'Construction',constructionHead]);
    await pool.execute('UPDATE profiles SET department_id=?,designation=? WHERE id=?', [designDepartment,'Studio Lead',designerHead]);
    await pool.execute('UPDATE profiles SET department_id=?,designation=? WHERE id=?', [constructionDepartment,'Construction Head',constructionHead]);
    await pool.execute("INSERT INTO leads (id,user_id,assigned_to,name,status,project_type) VALUES (?,?,?,'Asha','qualified','full_home'),(?,?,?,'Other','qualified','full_home')", [lead, sales, sales, otherLead, sales, sales]);
    await pool.execute("INSERT INTO projects (id,name,lead_id,services,total_amount,advance_paid,status,customer_name,customer_email,start_date,end_date) VALUES (?, 'Asha Design', ?, '[]', 1180.5, 590, 'in_progress','Asha','asha@example.invalid','2026-11-01','2026-12-31')", [design, lead]);
    await pool.execute("INSERT INTO projects (id,name,lead_id,parent_project_id,services,total_amount,advance_paid,status,customer_name,customer_email) VALUES (?, 'Asha Execution', ?, ?, '[]', 5000, 1000, 'in_progress','Asha','asha@example.invalid')", [exec, lead, design]);
    await pool.execute("INSERT INTO projects (id,name,lead_id,services,total_amount,advance_paid,status,customer_name,customer_email) VALUES (?, 'Other Home', ?, '[]', 9999, 1, 'in_progress','Other','other@example.invalid')", [other, otherLead]);
    await pool.execute('INSERT INTO project_members (id,project_id,user_id) VALUES (?,?,?)', [randomUUID(), design, member]);
    for (const id of [head,designerHead,constructionHead]) await pool.execute('INSERT INTO project_members (id,project_id,user_id) VALUES (?,?,?)', [randomUUID(), design, id]);
    await pool.execute('UPDATE projects SET department_id=?,owner_id=? WHERE id=?', [designDepartment,designerHead,design]);
    await pool.execute("INSERT INTO project_tasks (id,project_id,title,status) VALUES (?,?,'Moodboard','done')", [task, design]);
    await pool.execute("INSERT INTO hostinger_task_files (task_id,file_name,mime,bytes,uploaded_by) VALUES (?,'board.pdf','application/pdf',?,?)", [task, Buffer.from('%PDF-1.4 test'), member]);
    await pool.execute("INSERT INTO project_updates (id,project_id,event_type,title,is_internal,email_sent) VALUES (?,?,'note','Customer visible update',0,0),(?,?,'note','Internal only',1,0)", [randomUUID(), design, randomUUID(), design]);
    handler = createAccountHandler({ pool, origin, consumeRateLimit: async () => true });
  });
  afterAll(async () => { if (pool) { await pool.query('DROP DATABASE customer_portal_test'); await pool.end(); } });

  it('only Finance can invite; sales and delivery are refused', async () => {
    expect((await call(as(sales), 'invite-project-customer', { projectId: design })).status).toBe(403);
    expect((await call(as(member), 'invite-project-customer', { projectId: design })).status).toBe(403);
    const r = await call(as(finance), 'invite-project-customer', { projectId: design });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ invited: true, ready: false });
    const resent = await call(as(finance), 'invite-project-customer', { projectId: design });
    expect(resent.body).toEqual({ invited: true, ready: false });
    const [jobs] = await pool.query<mysql.RowDataPacket[]>("SELECT body FROM hostinger_lead_email_jobs WHERE recipient='asha@example.invalid' AND subject='Your project login — Interior Home Expert'");
    expect(jobs).toHaveLength(2);
    expect(jobs[0].body).not.toBe(jobs[1].body);
  });

  it('customer cannot sign in before setting a password, then claims the 48-hour invitation once', async () => {
    expect((await call('', 'sign-in', { email: 'asha@example.invalid', password: 'secret123' })).status).toBe(401);
    const t = await inviteToken('asha@example.invalid');
    expect((await call('', 'claim-customer-invite', { token: t, password: 'secret123' })).status).toBe(200);
    expect((await call('', 'claim-customer-invite', { token: t, password: 'another1' })).status).toBe(410);
    const login = await call('', 'sign-in', { email: 'ASHA@example.invalid', password: 'secret123' });
    expect(login.status).toBe(200);
    customerCookie = login.cookie!.split(';')[0];
  });

  it('expired invitation links are refused', async () => {
    await call(as(finance), 'invite-project-customer', { projectId: other });
    const t = await inviteToken('other@example.invalid');
    await pool.execute('UPDATE hostinger_customer_invites SET expires_at = TIMESTAMPADD(HOUR,-1,UTC_TIMESTAMP(6))');
    expect((await call('', 'claim-customer-invite', { token: t, password: 'secret123' })).status).toBe(410);
  });

  it('linking the execution project reuses the account and emails its login without resetting the password', async () => {
    const r = await call(as(finance), 'invite-project-customer', { projectId: exec });
    expect(r.body).toEqual({ invited: false, ready: true });
    const [linked] = await pool.query<mysql.RowDataPacket[]>('SELECT customer_user_id FROM projects WHERE id=?', [exec]);
    const customerId = linked[0].customer_user_id;
    const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT subject,body FROM hostinger_lead_email_jobs WHERE event_key=?', [`customer:${customerId}:project:${exec}:access`]);
    expect(rows).toHaveLength(1);
    expect(rows[0].subject).toBe('Your project is ready — Interior Home Expert');
    expect(rows[0].body).toContain('Login email: asha@example.invalid');
    expect(rows[0].body).toContain('Forgot password?');
    expect(rows[0].body).not.toContain('/customer-setup/');
  });

  it('customer sees only own projects, never another customer project', async () => {
    const r = await call(customerCookie, 'customer-projects');
    expect(r.status).toBe(200);
    expect(r.body.projects.map((p: { id: string }) => p.id).toSorted()).toEqual([design, exec].toSorted());
    expect((await call(customerCookie, 'customer-project', { projectId: other })).status).toBe(404);
  });

  it('project detail shows team, tasks and only customer-visible updates', async () => {
    const r = await call(customerCookie, 'customer-project', { projectId: design });
    expect(r.status).toBe(200);
    expect(r.body.project.total).toBe('1180.5000000000');
    expect(r.body.team.map((m: { id: string }) => m.id).toSorted()).toEqual([member,sales,manager,constructionHead].toSorted());
    expect(r.body.tasks[0]).toMatchObject({ title: 'Moodboard', fileName: 'board.pdf' });
    expect(r.body.updates.map((u: { title: string }) => u.title)).toEqual(['Customer visible update']);
  });

  it('customer sees Executive and Manager but no Sales or Design Head from any contact source in design and execution projects', async () => {
    for (const projectId of [design,exec]) {
      const r = await call(customerCookie, 'customer-project', { projectId });
      expect(r.status).toBe(200);
      expect(r.body.team).toContainEqual({ id:sales,name:'Staff sales_executive',phone:'+919800000002',designation:'Sales Executive' });
      expect(r.body.team).toContainEqual({ id:manager,name:'Staff Sales Manager',phone:'+919800000004',designation:'Sales Manager' });
      expect(r.body.team.some((m: { id:string }) => m.id === head || m.id === designerHead)).toBe(false);
      expect(r.body.team).toContainEqual({ id:constructionHead,name:'Staff team_head',phone:'+919800000001',designation:'Construction Head' });
      expect(r.body.team.some((m: { id:string }) => m.id === outsider)).toBe(false);
      expect(r.body.team.filter((m: { id:string }) => m.id === manager)).toHaveLength(1);
      expect(r.body.team.every((m: Record<string,unknown>) => Object.keys(m).toSorted().join(',') === 'designation,id,name,phone')).toBe(true);
    }
  });

  it('customer downloads own task document but not through another project', async () => {
    const ok = await call(customerCookie, 'customer-document', { projectId: design, id: task, kind: 'task' });
    expect(Buffer.from(ok.body.file.data, 'base64').toString()).toBe('%PDF-1.4 test');
    expect((await call(customerCookie, 'customer-document', { projectId: exec, id: task, kind: 'task' })).status).toBe(404);
  });

  it('also hides a Designer Head identified only by their saved designation title', async () => {
    const designationId = randomUUID();
    await pool.execute('INSERT INTO designations (id,title,is_head) VALUES (?,?,1)', [designationId,'Designer Head']);
    await pool.execute('UPDATE profiles SET designation_id=? WHERE id=?', [designationId,member]);
    try {
      for (const projectId of [design,exec]) {
        const r = await call(customerCookie, 'customer-project', { projectId });
        expect(r.status).toBe(200);
        expect(r.body.team.some((m: { id:string }) => m.id === member)).toBe(false);
        expect(r.body.team.some((m: { id:string }) => m.id === sales)).toBe(true);
      }
    } finally {
      await pool.execute('UPDATE profiles SET designation_id=NULL WHERE id=?', [member]);
    }
  });

  it('customer account cannot open staff screens', async () => {
    expect((await call(customerCookie, 'leads')).status).toBe(403);
    expect((await call(customerCookie, 'projects')).status).toBe(403);
    expect((await call(as(sales), 'customer-projects')).status).toBe(403);
  });

  it('a confirmed payment with no stored project still emails its login through the payment request id', async () => {
    const quote = (id: string, projectId: string | null) => pool.execute(
      "INSERT INTO quotations (id,lead_id,customer_name,customer_email,project_id,items,public_token,quote_number,status,version,sent_at,created_at,updated_at,advance_amount,advance_percent,discount_amount,discount_percent,gst_amount,gst_enabled,mrp,rate_per_sqft,subtotal,tax_percent,total_amount,apons) VALUES (?,?,?,?,?,'[]',?,?, 'approved',1,UTC_TIMESTAMP(6),UTC_TIMESTAMP(6),UTC_TIMESTAMP(6),0,0,0,0,0,0,0,0,0,0,0,0)",
      [id, lead, 'Asha', 'asha@example.invalid', projectId, `tok-${id}`, `Q-${id.slice(0,8)}`]);
    const payment = (id: string, quotationId: string) => pool.execute(
      "INSERT INTO payment_requests (id,quotation_id,lead_id,customer_name,customer_email,amount,method,purpose,status,project_id) VALUES (?,?,?,?,?,?,'online','advance','confirmed',?)",
      [id, quotationId, lead, 'Asha', 'asha@example.invalid', '590.00', null]);
    await quote(quoteA, design); await payment(payA, quoteA);
    await quote(quoteB, null); await payment(payB, quoteB);

    const r = await call(as(finance), 'invite-project-customer', { requestId: payA });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ invited: false, ready: true });
    const [jobs] = await pool.query<mysql.RowDataPacket[]>("SELECT body FROM hostinger_lead_email_jobs WHERE recipient='asha@example.invalid' AND subject='Your project is ready — Interior Home Expert' AND body LIKE '%Asha Design%'");
    expect(jobs).toHaveLength(1);
    expect(jobs[0].body).toContain('Asha Design');

    const missing = await call(as(finance), 'invite-project-customer', { requestId: payB });
    expect(missing.status).toBe(409);
    expect(missing.body.error).toBe('The project for this payment is not ready yet. Confirm the payment first.');
    expect((await call(as(finance), 'invite-project-customer', { requestId: randomUUID() })).status).toBe(404);
    expect((await call(as(finance), 'invite-project-customer', {})).status).toBe(400);
  });
});
