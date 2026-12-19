import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';
const socketPath = process.env.HOSTINGER_TEST_SOCKET;
describe.skipIf(!socketPath)('Hostinger project deletion on isolated MySQL', () => {
  let pool: mysql.Pool, handler: (r: Request) => Promise<Response>;
  const admin = randomUUID(), salesHead = randomUUID(), finance = randomUUID(), designHead = randomUUID();
  const lead = randomUUID(), design = randomUUID(), exec = randomUUID(), dept = randomUUID(), quote = randomUUID();
  const stage = randomUUID(), paidReq = randomUUID(), openReq = randomUUID(), otherReq = randomUUID(), tokens = new Map<string, string>();
  const origin = 'https://crm.example.invalid';
  async function call(actor: string, action: string, data?: unknown) {
    const res = await handler(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin, cookie: `__Host-crm_session=${tokens.get(actor)}` }, body: JSON.stringify({ action, data }) }));
    return { status: res.status, body: await res.json() };
  }
  async function count(sql: string, id: string) {
    const [rows] = await pool.query<mysql.RowDataPacket[]>(sql, [id]);
    return Number(rows[0]?.['n'] ?? -1);
  }
  beforeAll(async () => {
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('CREATE DATABASE project_delete_test'); await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'project_delete_test', multipleStatements: true, timezone: 'Z' });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/all-additive-tables.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    for (const [id, role] of [[admin, 'super_admin'], [salesHead, 'sales_head'], [finance, 'finance_head'], [designHead, 'team_head']]) {
      await pool.execute('INSERT INTO profiles (id,email,full_name,phone,is_active,joined_on) VALUES (?,?,?,?,1,?)', [id, `${id}@example.invalid`, 'Synthetic', '+919800000000', '2026-11-08']);
      await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)', [randomUUID(), id, role]);
      await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?,?,UTC_TIMESTAMP(6))', [id, `${id}@example.invalid`]);
      const s = createSession(); tokens.set(id, s.token); await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)', [s.tokenHash, id, s.expiresAt]);
    }
    await pool.execute("INSERT INTO departments (id,name,head_id) VALUES (?, 'Design', ?)", [dept, designHead]);
    await pool.execute("INSERT INTO leads (id,user_id,assigned_to,name,status,project_type) VALUES (?,?,?,'C','qualified','full_home')", [lead, salesHead, salesHead]);
    await pool.execute("INSERT INTO projects (id,name,lead_id,department_id,services,total_amount,advance_paid,status) VALUES (?, 'Design P', ?, ?, '[]', 1180.5, 590, 'in_progress')", [design, lead, dept]);
    await pool.execute("INSERT INTO projects (id,name,lead_id,parent_project_id,services,total_amount,advance_paid,status) VALUES (?, 'Exec P', ?, ?, '[]', 5000, 1000, 'in_progress')", [exec, lead, design]);
    await pool.execute("INSERT INTO project_payments (id,project_id,stage,amount,status) VALUES (?,?, 'Completion', 590.5, 'pending')", [stage, exec]);
    await pool.execute('INSERT INTO project_members (id,project_id,user_id) VALUES (?,?,?)', [randomUUID(), exec, designHead]);
    for (const [id, status, part] of [[paidReq, 'confirmed', null], [openReq, 'pending', stage]]) {
      await pool.execute("INSERT INTO payment_requests (id,amount,customer_name,lead_id,method,purpose,quotation_id,status,project_id,project_payment_id) VALUES (?,1000,'C',?,'upi','advance',?,?,?,?)", [id, lead, quote, status, exec, part]);
    }
    // A payment of another project must survive.
    await pool.execute("INSERT INTO payment_requests (id,amount,customer_name,lead_id,method,purpose,quotation_id,status,project_id) VALUES (?,500,'C',?,'upi','advance',?,'confirmed',?)", [otherReq, lead, quote, design]);
    await pool.execute("INSERT INTO payment_events (id,action,actor_side,payment_request_id,project_id) VALUES (?, 'confirmed', 'team', ?, ?)", [randomUUID(), paidReq, exec]);
    handler = createAccountHandler({ pool, origin, consumeRateLimit: async () => true });
  });
  afterAll(async () => { if (pool) { await pool.query('DROP DATABASE project_delete_test'); await pool.end(); } });

  it('only Super Admin can delete a project', async () => {
    for (const actor of [salesHead, finance, designHead]) expect((await call(actor, 'delete-project', { projectId: exec })).status).toBe(403);
    expect(await count('SELECT COUNT(*) n FROM projects WHERE id = ?', exec)).toBe(1);
  });
  it('a design project with an execution project is refused until that one is deleted', async () => {
    expect((await call(admin, 'delete-project', { projectId: design })).status).toBe(409);
    expect(await count('SELECT COUNT(*) n FROM projects WHERE id = ?', design)).toBe(1);
  });
  it('Finance desk: only Super Admin deletes a payment; an instalment stage reopens, a project advance is refused', async () => {
    const stageReq = randomUUID(), advance = randomUUID();
    await pool.execute("UPDATE project_payments SET status = 'paid', paid_at = UTC_TIMESTAMP(6) WHERE id = ?", [stage]);
    await pool.execute("INSERT INTO payment_requests (id,amount,customer_name,lead_id,method,purpose,quotation_id,status,project_id,project_payment_id) VALUES (?,590.5,'C',?,'upi','balance',?,'confirmed',?,?)", [stageReq, lead, quote, exec, stage]);
    await pool.execute("INSERT INTO receipts (id,fy,seq,receipt_no,payment_request_id,issued_at) VALUES (?, '2026-27', 1, 'IHE/2026-27/00001', ?, UTC_TIMESTAMP(6))", [randomUUID(), stageReq]);
    await pool.execute("INSERT INTO payment_requests (id,amount,customer_name,lead_id,method,purpose,quotation_id,status,project_id) VALUES (?,1000,'C',?,'upi','advance',?,'confirmed',?)", [advance, lead, quote, exec]);
    for (const actor of [salesHead, finance, designHead]) expect((await call(actor, 'delete-payment', { requestId: stageReq })).status).toBe(403);
    expect(await count('SELECT COUNT(*) n FROM payment_requests WHERE id = ?', stageReq)).toBe(1);
    expect((await call(admin, 'delete-payment', { requestId: advance })).status).toBe(409);
    expect((await call(admin, 'delete-payment', { requestId: stageReq })).status).toBe(200);
    expect(await count('SELECT COUNT(*) n FROM payment_requests WHERE id = ?', stageReq)).toBe(0);
    expect(await count('SELECT COUNT(*) n FROM receipts WHERE payment_request_id = ?', stageReq)).toBe(0);
    expect(await count("SELECT COUNT(*) n FROM project_payments WHERE id = ? AND status = 'pending' AND paid_at IS NULL", stage)).toBe(1);
    expect(await count("SELECT COUNT(*) n FROM audit_logs WHERE entity_type = 'payment' AND action = 'deleted' AND entity_id = ?", stageReq)).toBe(1);
    expect((await call(admin, 'delete-payment', { requestId: openReq })).status).toBe(200);
    expect((await call(admin, 'delete-payment', { requestId: openReq })).status).toBe(404);
  });
  it('Super Admin deletes the project with all its payment records; history is written', async () => {
    expect((await call(admin, 'delete-project', { projectId: exec })).status).toBe(200);
    expect(await count('SELECT COUNT(*) n FROM projects WHERE id = ?', exec)).toBe(0);
    expect(await count('SELECT COUNT(*) n FROM project_payments WHERE project_id = ?', exec)).toBe(0);
    expect(await count('SELECT COUNT(*) n FROM project_members WHERE project_id = ?', exec)).toBe(0);
    expect(await count('SELECT COUNT(*) n FROM payment_requests WHERE id = ?', paidReq)).toBe(0);
    expect(await count('SELECT COUNT(*) n FROM payment_requests WHERE project_id = ?', exec)).toBe(0);
    expect(await count('SELECT COUNT(*) n FROM payment_events WHERE payment_request_id = ?', paidReq)).toBe(0);
    expect(await count('SELECT COUNT(*) n FROM refund_requests WHERE payment_request_id = ?', paidReq)).toBe(0);
    expect(await count('SELECT COUNT(*) n FROM payment_requests WHERE id = ?', otherReq)).toBe(1);
    expect(await count("SELECT COUNT(*) n FROM audit_logs WHERE entity_type = 'project' AND action = 'deleted' AND entity_id = ?", exec)).toBe(1);
    expect((await call(admin, 'project', { projectId: exec })).status).toBe(404);
    expect((await call(admin, 'delete-project', { projectId: design })).status).toBe(200);
  });
});
