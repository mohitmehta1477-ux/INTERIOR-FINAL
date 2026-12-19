import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';
const socketPath = process.env.HOSTINGER_TEST_SOCKET;
describe.skipIf(!socketPath)('Hostinger project visibility on isolated MySQL', () => {
  let pool: mysql.Pool, handler: (r: Request) => Promise<Response>;
  const admin = randomUUID(), sales = randomUUID(), outsider = randomUUID(), member = randomUUID(), designHead = randomUUID(), customer = randomUUID();
  const lead = randomUUID(), design = randomUUID(), exec = randomUUID(), dept = randomUUID(), tokens = new Map<string, string>();
  const origin = 'https://crm.example.invalid';
  async function call(actor: string, action: string, data?: unknown, extra: Record<string, string> = {}) {
    const res = await handler(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin, cookie: `__Host-crm_session=${tokens.get(actor)}`, ...extra }, body: JSON.stringify({ action, data }) }));
    return { status: res.status, body: await res.json() };
  }
  beforeAll(async () => {
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('CREATE DATABASE project_test'); await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'project_test', multipleStatements: true, timezone: 'Z' });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/lead-support-schema.sql', 'mysql/task-schema.sql', 'mysql/handover-schema.sql', 'mysql/date-request-schema.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    await pool.query(readFileSync('deploy/hostinger/mysql/execution-closure-schema.sql','utf8').replace(/^DELIMITER.*$/gm,'').replace(/END\$\$/g,'END;'));
    for (const [id, role] of [[admin, 'super_admin'], [sales, 'sales_executive'], [outsider, 'sales_executive'], [member, 'team_member'], [designHead, 'team_head'], [customer, 'customer']]) {
      await pool.execute('INSERT INTO profiles (id,email,full_name,phone,is_active,joined_on) VALUES (?,?,?,?,1,?)', [id, `${id}@example.invalid`, 'Synthetic', '+919800000000', '2026-11-08']);
      await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)', [randomUUID(), id, role]);
      await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?,?,UTC_TIMESTAMP(6))', [id, `${id}@example.invalid`]);
      const s = createSession(); tokens.set(id, s.token); await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)', [s.tokenHash, id, s.expiresAt]);
    }
    await pool.execute("INSERT INTO departments (id,name,head_id) VALUES (?, 'Design', ?)", [dept, designHead]);
    await pool.execute("INSERT INTO leads (id,user_id,assigned_to,name,status,project_type) VALUES (?,?,?,'C','qualified','full_home')", [lead, sales, sales]);
    await pool.execute("INSERT INTO projects (id,name,lead_id,department_id,services,total_amount,advance_paid,status) VALUES (?, 'Design P', ?, ?, '[]', 1180.5, 590, 'in_progress')", [design, lead, dept]);
    await pool.execute("UPDATE projects SET start_date='2026-11-01', end_date='2026-12-31' WHERE id=?", [design]);
    await pool.execute("INSERT INTO projects (id,name,lead_id,parent_project_id,services,total_amount,advance_paid,status) VALUES (?, 'Exec P', ?, ?, '[]', 5000, 1000, 'in_progress')", [exec, lead, design]);
    await pool.execute("INSERT INTO project_payments (id,project_id,stage,amount,status) VALUES (?,?, 'Completion', 590.5, 'pending')", [randomUUID(), design]);
    await pool.execute('INSERT INTO project_members (id,project_id,user_id) VALUES (?,?,?)', [randomUUID(), exec, member]);
    await pool.execute("UPDATE projects SET customer_email='c@example.invalid' WHERE id=?", [design]);
    handler = createAccountHandler({ pool, origin, consumeRateLimit: async () => true });
  });
  afterAll(async () => { if (pool) { await pool.query('DROP DATABASE project_test'); await pool.end(); } });
  it('super admin sees all projects with exact money', async () => {
    const r = await call(admin, 'projects');
    expect(r.body.projects.map((p: { id: string }) => p.id).toSorted()).toEqual([design, exec].toSorted());
    expect(r.body.projects.find((p: { id: string }) => p.id === design).total_amount).toBe('1180.5000000000');
  });
  it('lead owner sees own projects; other sales executive sees none', async () => {
    expect((await call(sales, 'projects')).body.projects).toHaveLength(2);
    expect((await call(outsider, 'projects')).body.projects).toHaveLength(0);
    expect((await call(outsider, 'project', { projectId: design })).status).toBe(404);
  });
  it('delivery member sees only their project with no amounts', async () => {
    const r = await call(member, 'projects');
    expect(r.body.projects.map((p: { id: string }) => p.id)).toEqual([exec]);
    expect(r.body.projects[0].total_amount).toBeUndefined();
    const d = await call(member, 'project', { projectId: exec });
    expect(d.body.project.kind).toBe('execution');
    expect(d.body.linked).toHaveLength(0);
  });
  it('department head reads design stages without amounts', async () => {
    const d = await call(designHead, 'project', { projectId: design });
    expect(d.status).toBe(200);
    expect(d.body.stages).toHaveLength(1);
    expect(d.body.stages[0].amount).toBeUndefined();
  });
  it('customers are refused employee project reads', async () => {
    expect((await call(customer, 'projects')).status).toBe(403);
  });
  describe('tasks', () => {
    let task = '';
    const pdf = Buffer.from('%PDF-1.4 synthetic').toString('base64');
    it('only the delivery team creates tasks, within project dates', async () => {
      expect((await call(sales, 'create-task', { projectId: design, title: 'Layout', startDate: '2026-11-02', dueDate: '2026-11-10' })).status).toBe(403);
      expect((await call(designHead, 'create-task', { projectId: design, title: 'Layout', startDate: '2026-10-02', dueDate: '2026-11-10' })).status).toBe(409);
      expect((await call(designHead, 'create-task', { projectId: design, title: 'Layout', startDate: '2026-11-10', dueDate: '2026-11-02' })).status).toBe(400);
      const r = await call(designHead, 'create-task', { projectId: design, title: 'Layout', startDate: '2026-11-02', dueDate: '2026-11-10' });
      expect(r.status).toBe(201); task = r.body.id;
      expect((await call(outsider, 'tasks', { projectId: design })).status).toBe(404);
      expect((await call(sales, 'tasks', { projectId: design })).body.canManage).toBe(false);
    });
    it('completion requires a real file and the upload header', async () => {
      expect((await call(designHead, 'complete-task', { taskId: task, file: { name: 'a.pdf', type: 'application/pdf', dataBase64: pdf } })).status).toBe(400);
      expect((await call(designHead, 'complete-task', { taskId: task, file: { name: 'a.pdf', type: 'application/pdf', dataBase64: Buffer.from('fake').toString('base64') } }, { 'x-crm-upload': 'task' })).status).toBe(400);
      expect((await call(designHead, 'complete-task', { taskId: task, file: { name: 'a.pdf', type: 'application/pdf', dataBase64: pdf } }, { 'x-crm-upload': 'task' })).status).toBe(200);
      const list = await call(designHead, 'tasks', { projectId: design });
      expect(list.body.tasks[0].status).toBe('done');
      expect(list.body.tasks[0].fileName).toBe('a.pdf');
      expect((await call(outsider, 'task-file', { taskId: task })).status).toBe(404);
      expect((await call(designHead, 'task-status', { taskId: task, status: 'todo' })).status).toBe(409);
    });
  });
  describe('dates', () => {
    it('design team sets the completion date once; it then locks', async () => {
      await pool.execute('UPDATE projects SET start_date=NULL,end_date=NULL WHERE id=?', [design]);
      expect((await call(sales, 'set-project-dates', { projectId: design, endDate: '2026-12-31' })).status).toBe(403);
      expect((await call(designHead, 'project-date-permission', { projectId: design })).body.allowed).toBe(true);
      const ok = await call(designHead, 'set-project-dates', { projectId: design, endDate: '2027-01-31' });
      expect(ok.status).toBe(200);
      expect(ok.body.start).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect((await call(designHead, 'set-project-dates', { projectId: design, endDate: '2027-02-28' })).status).toBe(409);
      expect((await call(designHead, 'project-date-permission', { projectId: design })).body.allowed).toBe(false);
    });
    it('execution dates are refused for anyone except the assigned Site Engineer', async () => {
      expect((await call(admin, 'set-project-dates', { projectId: exec, startDate: '2027-01-01', endDate: '2027-03-01' })).status).toBe(403);
      expect((await call(member, 'project-date-permission', { projectId: exec })).body.allowed).toBe(false);
    });
  });
  /** Calls a public (customer link) endpoint the way the browser does. */
  const publicCaller = (path: string) => async (action: string, data: unknown) => {
    const res = await handler(new Request(`${origin}/api/public/${path}`, { method: 'POST', headers: { origin }, body: JSON.stringify({ action, data }) }));
    return { status: res.status, body: await res.json() };
  };
  describe('handover', () => {
    const pdf = Buffer.from('%PDF-1.4 handover').toString('base64');
    const pub = publicCaller('hostinger-handover');
    let token = '';
    it('only the design team sends one handover, with a real document', async () => {
      const send = { projectId: design, file: { name: 'h.pdf', type: 'application/pdf', dataBase64: pdf } };
      expect((await call(sales, 'send-handover', send, { 'x-crm-upload': 'handover' })).status).toBe(403);
      expect((await call(designHead, 'send-handover', { ...send, file: { ...send.file, dataBase64: Buffer.from('x').toString('base64') } }, { 'x-crm-upload': 'handover' })).status).toBe(400);
      const ok = await call(designHead, 'send-handover', send, { 'x-crm-upload': 'handover' });
      expect(ok.status).toBe(201); token = ok.body.url.split('/handover/')[1];
      expect((await call(designHead, 'send-handover', send, { 'x-crm-upload': 'handover' })).status).toBe(409);
      expect((await call(member, 'send-handover', { ...send, projectId: exec }, { 'x-crm-upload': 'handover' })).status).toBe(409);
      const [jobs] = await pool.execute<mysql.RowDataPacket[]>("SELECT COUNT(*) n FROM hostinger_lead_email_jobs WHERE recipient='c@example.invalid'");
      expect(Number(jobs[0].n)).toBe(1);
    });
    it('public view is allowlisted and the customer decision closes the project once', async () => {
      const view = await pub('read', { token });
      expect(Object.keys(view.body).toSorted()).toEqual(['customerName', 'customerNote', 'decidedAt', 'fileName', 'kind', 'note', 'projectName', 'status']);
      expect((await pub('read', { token: 'a'.repeat(48) })).status).toBe(404);
      expect((await pub('decide', { token, decision: 'close' })).body.status).toBe('approved_closed');
      expect((await pub('decide', { token, decision: 'close' })).status).toBe(200);
      expect((await pub('decide', { token, decision: 'execution' })).status).toBe(409);
      const [p] = await pool.execute<mysql.RowDataPacket[]>('SELECT status FROM projects WHERE id=?', [design]);
      expect(p[0].status).toBe('completed');
    });
    it('expired links are refused', async () => {
      await pool.execute("UPDATE project_handovers SET status='pending', migration_pending_project=project_id WHERE project_id=?", [design]);
      await pool.execute('UPDATE hostinger_handover_links SET expires_at = TIMESTAMPADD(DAY,-1,UTC_TIMESTAMP(6))');
      expect((await pub('decide', { token, decision: 'close' })).status).toBe(410);
    });
  });
  describe('site engineer', () => {
    const ch = randomUUID(), eng = randomUUID(), cdept = randomUUID();
    beforeAll(async () => {
      await pool.execute("INSERT INTO departments (id,name,head_id) VALUES (?, 'Construction', ?)", [cdept, ch]);
      for (const [id, role, des] of [[ch, 'team_head', 'Head'], [eng, 'team_member', 'Site Engineer']]) {
        await pool.execute('INSERT INTO profiles (id,email,full_name,is_active,joined_on,department_id,designation) VALUES (?,?,?,1,?,?,?)', [id, `${id}@example.invalid`, 'S', '2026-11-08', cdept, des]);
        await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)', [randomUUID(), id, role]);
        await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?,?,UTC_TIMESTAMP(6))', [id, `${id}@example.invalid`]);
        const s = createSession(); tokens.set(id, s.token); await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)', [s.tokenHash, id, s.expiresAt]);
      }
      await pool.execute('UPDATE projects SET department_id=?, awaiting_construction_head=1 WHERE id=?', [cdept, exec]);
    });
    it('only the Construction Head assigns; the engineer then sets dates once', async () => {
      expect((await call(admin, 'assign-site-engineer', { projectId: exec, engineerId: eng })).status).toBe(403);
      const opts = await call(ch, 'site-engineers', { projectId: exec });
      expect(opts.body.engineers.map((e: { id: string }) => e.id)).toEqual([eng]);
      expect((await call(ch, 'assign-site-engineer', { projectId: exec, engineerId: member })).status).toBe(409);
      expect((await call(ch, 'assign-site-engineer', { projectId: exec, engineerId: eng })).status).toBe(200);
      expect((await call(ch, 'set-project-dates', { projectId: exec, startDate: '2027-01-01', endDate: '2027-03-01' })).status).toBe(403);
      expect((await call(eng, 'set-project-dates', { projectId: exec, startDate: '2027-01-01', endDate: '2027-03-01' })).status).toBe(200);
      expect((await call(eng, 'set-project-dates', { projectId: exec, startDate: '2027-01-01', endDate: '2027-04-01' })).status).toBe(409);
    });
  });
  describe('vendors', () => {
    const quote = randomUUID(); let vendorA = '', vendorB = '';
    beforeAll(async () => {
      await pool.execute("UPDATE leads SET pincode='110001' WHERE id=?", [lead]);
      await pool.execute("INSERT INTO quotations (id,lead_id,customer_name,quote_number,public_token,status,version,sent_at,advance_amount,apons,discount_amount,discount_percent,gst_amount,gst_enabled,mrp,rate_per_sqft,subtotal,tax_percent,total_amount,items) VALUES (?,?,'C','Q-V','t','approved',1,UTC_TIMESTAMP(6),100,0,0,0,0,0,0,0,999999,0,999999,?)", [quote, lead, JSON.stringify([{ name: 'Wall', description: 'Paint', quantity: 2, unit: 'sqft', rate: 777777 }, { name: 'Floor', quantity: 1, rate: 888888 }])]);
      await pool.execute('UPDATE projects SET quotation_id=? WHERE id=?', [quote, exec]);
    });
    it('only Super Admin onboards vendors; inputs are validated', async () => {
      const v = { name: 'Vendor A', email: 'va@example.invalid', phone: '9876543210', address: 'Delhi', pincode: '110001', password: 'secret123' };
      expect((await call(sales, 'create-vendor', v)).status).toBe(403);
      expect((await call(admin, 'create-vendor', { ...v, pincode: '11' })).status).toBe(400);
      const a = await call(admin, 'create-vendor', v); expect(a.status).toBe(201); vendorA = a.body.vendorId;
      expect((await call(admin, 'create-vendor', v)).status).toBe(409);
      vendorB = (await call(admin, 'create-vendor', { ...v, name: 'Vendor B', email: 'vb@example.invalid' })).body.vendorId;
      for (const id of [vendorA, vendorB]) { const s = createSession(); tokens.set(id, s.token); await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)', [s.tokenHash, id, s.expiresAt]); }
      expect((await call(admin, 'vendors')).body.vendors.length).toBe(2);
    });
    it('vendors see rate-free items, bid, and the Construction Head fixes one', async () => {
      const opp = await call(vendorA, 'vendor-opportunities');
      expect(opp.body.opportunities.length).toBe(1);
      expect(JSON.stringify(opp.body)).not.toMatch(/777777|888888|999999|quotationId/);
      expect((await call(vendorA, 'submit-vendor-bid', { projectId: exec, rates: ['10'] })).status).toBe(400);
      expect((await call(vendorA, 'submit-vendor-bid', { projectId: exec, rates: ['10', '5'] })).status).toBe(200);
      expect((await call(vendorB, 'submit-vendor-bid', { projectId: exec, rates: ['8', '5'] })).status).toBe(200);
      const [heads] = await pool.execute<mysql.RowDataPacket[]>("SELECT head_id FROM departments WHERE name='Construction'");
      const head = heads[0].head_id;
      expect((await call(sales, 'vendor-bids', { projectId: exec })).body.canView).toBe(false);
      const bids = await call(head, 'vendor-bids', { projectId: exec });
      expect(bids.body.bids.map((b: { total: string }) => Number(b.total))).toEqual([21, 25]);
      expect((await call(admin, 'select-vendor', { projectId: exec, vendorId: vendorB })).status).toBe(403);
      expect((await call(head, 'select-vendor', { projectId: exec, vendorId: vendorB })).status).toBe(200);
      expect((await call(head, 'select-vendor', { projectId: exec, vendorId: vendorA })).status).toBe(409);
      expect((await call(vendorA, 'vendor-opportunities')).body.opportunities.length).toBe(0);
      expect((await call(vendorA, 'submit-vendor-bid', { projectId: exec, rates: ['1', '1'] })).status).toBe(409);
      expect((await call(admin, 'set-vendor-active', { vendorId: vendorB, active: false })).status).toBe(200);
      expect((await call(vendorB, 'vendor-opportunities')).status).toBe(401);
    });
  });
  describe('date change requests', () => {
    const pub = publicCaller('hostinger-date-request');
    let eng = '', token = '';
    beforeAll(async () => {
      const [rows] = await pool.execute<mysql.RowDataPacket[]>('SELECT owner_id,end_date FROM projects WHERE id=?', [exec]); eng = rows[0].owner_id;
      await pool.execute("UPDATE projects SET status='in_progress', customer_email='c@example.invalid', end_date='2027-03-01' WHERE id=?", [exec]);
    });
    it('only the assigned engineer requests; one pending at a time', async () => {
      const body = { projectId: exec, newDate: '2027-05-01', reason: 'Material delay' };
      expect((await call(admin, 'request-date-change', body)).status).toBe(403);
      expect((await call(eng, 'request-date-change', { ...body, newDate: '2026-01-01' })).status).toBe(400);
      const r = await call(eng, 'request-date-change', body); expect(r.status).toBe(201);
      expect((await call(eng, 'request-date-change', body)).status).toBe(409);
      token = (await call(eng, 'date-requests', { projectId: exec })).body.requests[0].reviewToken;
      expect(token).toMatch(/^[a-f0-9]{48}$/);
    });
    it('customer view is allowlisted; approval moves the date once', async () => {
      const v = await pub('read', { token });
      expect(Object.keys(v.body).toSorted()).toEqual(['customerName', 'decidedAt', 'newDate', 'oldDate', 'projectName', 'reason', 'status']);
      expect((await pub('decide', { token, approve: true })).body.status).toBe('approved');
      expect((await pub('decide', { token, approve: true })).status).toBe(200);
      expect((await pub('decide', { token, approve: false })).status).toBe(409);
      const [p] = await pool.execute<mysql.RowDataPacket[]>('SELECT end_date FROM projects WHERE id=?', [exec]);
      expect(new Date(p[0].end_date).toISOString().slice(0, 10)).toBe('2027-05-01');
    });
    it('expired links cannot change dates', async () => {
      await call(eng, 'request-date-change', { projectId: exec, newDate: '2027-06-01', reason: 'Weather delay' });
      const t = (await call(eng, 'date-requests', { projectId: exec })).body.requests[0].reviewToken;
      await pool.execute('UPDATE hostinger_date_request_links SET expires_at = TIMESTAMPADD(DAY,-1,UTC_TIMESTAMP(6))');
      expect((await pub('decide', { token: t, approve: true })).status).toBe(410);
    });
  });
  describe('final execution closure', () => {
    let engineer = '', task = '', token = '';
    const pdf = Buffer.from('%PDF-1.4 final site').toString('base64');
    const send = () => call(engineer,'send-handover',{ projectId:exec,file:{ name:'final.pdf',type:'application/pdf',dataBase64:pdf } },{ 'x-crm-upload':'handover' });
    async function decide(decision:string,note?:string) {
      const r = await handler(new Request(`${origin}/api/public/hostinger-handover`,{ method:'POST',headers:{ origin },body:JSON.stringify({ action:'decide',data:{ token,decision,...(note ? { note } : {}) } }) }));
      return { status:r.status,body:await r.json() };
    }
    beforeAll(async () => {
      const [r] = await pool.execute<mysql.RowDataPacket[]>('SELECT owner_id FROM projects WHERE id=?',[exec]); engineer=r[0].owner_id;
      await pool.execute('UPDATE projects SET advance_paid=total_amount WHERE id=?',[exec]);
    });
    it('requires completed tasks and private completion documents',async () => {
      expect((await send()).status).toBe(409);
      const r=await call(engineer,'create-task',{ projectId:exec,title:'Final site check',startDate:'2027-01-02',dueDate:'2027-02-01' }); task=r.body.id;
      expect(r.status).toBe(201);
      expect((await send()).status).toBe(409);
      await pool.execute("UPDATE project_tasks SET status='done',attachment_path='old-cloud-path' WHERE id=?",[task]);
      expect((await send()).status).toBe(409);
      await pool.execute("UPDATE project_tasks SET status='todo' WHERE id=?",[task]);
      expect((await call(engineer,'complete-task',{ taskId:task,file:{ name:'site.pdf',type:'application/pdf',dataBase64:pdf } },{ 'x-crm-upload':'task' })).status).toBe(200);
    });
    it('requires resolved issues and cleared dues before sending',async () => {
      const issue=randomUUID();
      await pool.execute("INSERT INTO escalations(id,project_id,raised_by,status,title) VALUES (?,?,?,'open','Site issue')",[issue,exec,engineer]);
      expect((await send()).status).toBe(409);
      await pool.execute("UPDATE escalations SET status='resolved' WHERE id=?",[issue]);
      await pool.execute('UPDATE projects SET advance_paid=total_amount-1 WHERE id=?',[exec]);
      expect((await send()).status).toBe(409);
      await pool.execute('UPDATE projects SET advance_paid=total_amount WHERE id=?',[exec]);
      const sent=await send(); expect(sent.status).toBe(201); token=sent.body.url.split('/handover/')[1];
    });
    it('refuses direct status closure without customer final acceptance',async () => {
      await expect(pool.execute("UPDATE projects SET status='completed' WHERE id=?",[exec])).rejects.toMatchObject({ sqlState:'45000' });
      const [rows]=await pool.execute<mysql.RowDataPacket[]>('SELECT status FROM projects WHERE id=?',[exec]); expect(rows[0].status).toBe('in_progress');
    });
    it('requires an active Construction Head and completion date on approval',async () => {
      const [p]=await pool.execute<mysql.RowDataPacket[]>('SELECT department_id FROM projects WHERE id=?',[exec]);
      const [h]=await pool.execute<mysql.RowDataPacket[]>('SELECT head_id FROM departments WHERE id=?',[p[0].department_id]);
      await pool.execute('UPDATE profiles SET is_active=0 WHERE id=?',[h[0].head_id]);
      expect((await decide('close')).status).toBe(409);
      await pool.execute('UPDATE profiles SET is_active=1 WHERE id=?',[h[0].head_id]);
      await pool.execute('UPDATE projects SET end_date=NULL WHERE id=?',[exec]);
      expect((await decide('close')).status).toBe(409);
      await pool.execute("UPDATE projects SET end_date='2027-05-01' WHERE id=?",[exec]);
    });
    it('requires a reason for changes and leaves the project open',async () => {
      expect((await decide('execution')).status).toBe(400);
      expect((await decide('reject')).status).toBe(400);
      expect((await decide('reject','Fix the finish')).body.status).toBe('rejected');
      const [rows]=await pool.execute<mysql.RowDataPacket[]>('SELECT status FROM projects WHERE id=?',[exec]); expect(rows[0].status).toBe('in_progress');
      const sent=await send(); expect(sent.status).toBe(201); token=sent.body.url.split('/handover/')[1];
    });
    it('rechecks readiness on acceptance and rolls back approval when blocked',async () => {
      await pool.execute('UPDATE projects SET advance_paid=total_amount-1 WHERE id=?',[exec]);
      expect((await decide('close')).status).toBe(409);
      const [rows]=await pool.execute<mysql.RowDataPacket[]>("SELECT status FROM project_handovers WHERE project_id=? AND status='pending'",[exec]); expect(rows).toHaveLength(1);
      await pool.execute('UPDATE projects SET advance_paid=total_amount WHERE id=?',[exec]);
    });
    it('closes only the execution child once and queues closure email once',async () => {
      expect((await decide('close')).body.status).toBe('approved_closed');
      expect((await decide('close')).status).toBe(200);
      const [p]=await pool.execute<mysql.RowDataPacket[]>('SELECT status FROM projects WHERE id=?',[exec]); expect(p[0].status).toBe('completed');
      const [h]=await pool.execute<mysql.RowDataPacket[]>("SELECT kind FROM project_handovers WHERE project_id=? AND status='approved_closed'",[exec]); expect(h[0].kind).toBe('execution_final');
      const [parent]=await pool.execute<mysql.RowDataPacket[]>('SELECT kind FROM project_handovers WHERE project_id=?',[design]); expect(parent[0].kind).toBe('design');
      const [jobs]=await pool.execute<mysql.RowDataPacket[]>("SELECT COUNT(*) n FROM hostinger_lead_email_jobs WHERE event_key LIKE '%:closed'"); expect(Number(jobs[0].n)).toBe(1);
    });
  });
});
