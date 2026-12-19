import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';

const socketPath = process.env.HOSTINGER_TEST_SOCKET;
const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40, 7)]).toString('base64');
describe.skipIf(!socketPath)('Hostinger site visit requests, head approval and customer reports on isolated MySQL', () => {
  let pool: mysql.Pool, handler: (r: Request) => Promise<Response>;
  const origin = 'https://crm.example.invalid';
  const head = randomUUID(), designer = randomUUID(), outsider = randomUUID(), customer = randomUUID(), otherCustomer = randomUUID();
  const dept = randomUUID(), lead = randomUUID(), project = randomUUID(), otherLead = randomUUID(), otherProject = randomUUID();
  const tokens = new Map<string, string>();
  async function call(id: string, action: string, data?: unknown, headers: Record<string, string> = {}) {
    const res = await handler(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin, cookie: `__Host-crm_session=${tokens.get(id)}`, ...headers }, body: JSON.stringify(data === undefined ? { action } : { action, data }) }));
    return { status: res.status, body: await res.json() };
  }
  const upload = { 'x-crm-upload': 'site-visit' };
  beforeAll(async () => {
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('CREATE DATABASE visits_test'); await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'visits_test', multipleStatements: true, timezone: 'Z', dateStrings: true });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/lead-support-schema.sql', 'mysql/quotation-schema.sql', 'mysql/site-visit-schema.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    await pool.execute("INSERT INTO departments (id,name,head_id) VALUES (?,'Design',?)", [dept, head]);
    const people: [string, string, string | null][] = [[head, 'team_head', dept], [designer, 'team_member', dept], [outsider, 'team_member', null], [customer, 'customer', null], [otherCustomer, 'customer', null]];
    for (const [id, role, d] of people) {
      await pool.execute('INSERT INTO profiles (id,email,full_name,phone,is_active,joined_on,department_id) VALUES (?,?,?,?,1,?,?)', [id, `${id}@example.invalid`, role, '+919800000001', '2026-01-01', d]);
      await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)', [randomUUID(), id, role]);
      await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?,?,UTC_TIMESTAMP(6))', [id, `${id}@example.invalid`]);
      const s = createSession(); tokens.set(id, s.token); await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)', [s.tokenHash, id, s.expiresAt]);
    }
    await pool.execute("INSERT INTO leads (id,user_id,assigned_to,name,status,project_type) VALUES (?,?,?,'Asha','qualified','full_home'),(?,?,?,'Other','qualified','full_home')", [lead, designer, designer, otherLead, designer, designer]);
    await pool.execute("INSERT INTO projects (id,name,lead_id,department_id,services,total_amount,advance_paid,status,customer_name,customer_email,customer_user_id) VALUES (?,'Asha Home',?,?,'[]',1,0,'in_progress','Asha','asha@example.invalid',?),(?,'Other Home',?,NULL,'[]',1,0,'in_progress','Other',NULL,?)", [project, lead, dept, customer, otherProject, otherLead, otherCustomer]);
    await pool.execute('INSERT INTO project_members (id,project_id,user_id) VALUES (?,?,?)', [randomUUID(), project, designer]);
    handler = createAccountHandler({ pool, origin, consumeRateLimit: async () => true });
  });
  afterAll(async () => { if (pool) { await pool.query('DROP DATABASE visits_test'); await pool.end(); } });

  it('team requests, only the head decides once, one report per approved visit, customer sees own photos only', async () => {
    const ask = { projectId: project, visitDate: '2026-11-25', purpose: 'Check false ceiling' };
    expect((await call(head, 'request-site-visit', ask)).status).toBe(403);
    expect((await call(outsider, 'request-site-visit', ask)).status).toBe(404);
    expect((await call(customer, 'request-site-visit', ask)).status).toBe(403);
    const r = await call(designer, 'request-site-visit', ask);
    expect(r.status).toBe(201);
    const inbox = (await call(head, 'my-approvals')).body;
    expect(inbox.map((i: { kind: string; id: string }) => [i.kind, i.id])).toEqual([['site_visit', r.body.id]]);
    expect((await call(designer, 'my-approvals')).body).toHaveLength(0);
    const report = { projectId: project, requestId: r.body.id, visitDate: '2026-11-25', notes: 'Ceiling frame done', photos: [{ name: 'c.png', type: 'image/png', dataBase64: png }] };
    expect((await call(designer, 'send-visit-report', report, upload)).status).toBe(409);
    expect((await call(designer, 'decide-site-visit', { id: r.body.id, approve: true })).status).toBe(403);
    expect((await call(head, 'decide-site-visit', { id: r.body.id, approve: true, note: 'OK' })).status).toBe(200);
    expect((await call(head, 'decide-site-visit', { id: r.body.id, approve: false })).status).toBe(409);
    expect((await call(designer, 'visit-requests', { projectId: project })).body.items[0].status).toBe('approved');
    expect((await call(designer, 'send-visit-report', report)).status).toBe(400);
    expect((await call(designer, 'send-visit-report', { ...report, photos: [{ name: 'x.png', type: 'image/png', dataBase64: Buffer.from('not a picture').toString('base64') }] }, upload)).status).toBe(400);
    const sent = await call(designer, 'send-visit-report', report, upload);
    expect(sent.status).toBe(201);
    expect(sent.body.emailSent).toBe(true);
    expect((await call(designer, 'send-visit-report', report, upload)).status).toBe(409);
    const [mine] = (await call(customer, 'visit-reports', { projectId: project })).body;
    expect(mine.notes).toBe('Ceiling frame done');
    expect((await call(customer, 'visit-photo', { id: mine.photoIds[0] })).body.file.data).toBe(png);
    expect((await call(otherCustomer, 'visit-photo', { id: mine.photoIds[0] })).status).toBe(404);
    expect((await call(otherCustomer, 'visit-reports', { projectId: project })).status).toBe(404);
    expect((await call(customer, 'visit-requests', { projectId: project })).status).toBe(403);
    const [jobs] = await pool.query<mysql.RowDataPacket[]>("SELECT recipient FROM hostinger_lead_email_jobs WHERE event_key LIKE 'site-visit:%'");
    expect(jobs.map((j) => j.recipient)).toEqual(['asha@example.invalid']);
    const [n] = await pool.query<mysql.RowDataPacket[]>('SELECT title FROM notifications WHERE user_id = ? ORDER BY created_at', [designer]);
    expect(n.map((x) => x.title)).toContain('Site visit approved');
  });
});
