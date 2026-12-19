import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';

const socketPath = process.env.HOSTINGER_TEST_SOCKET;
describe.skipIf(!socketPath)('Hostinger mail queue screen on isolated MySQL', () => {
  let pool: mysql.Pool, handler: (r: Request) => Promise<Response>, plain: (r: Request) => Promise<Response>;
  const origin = 'https://crm.example.invalid';
  const admin = randomUUID(), head = randomUUID();
  const tokens = new Map<string, string>();

  async function call(id: string | null, action: string, data?: unknown) {
    const cookie = id ? `__Host-crm_session=${tokens.get(id)}` : '';
    const res = await handler(new Request(`${origin}/api/hostinger/account`, {
      method: 'POST',
      headers: { origin, cookie },
      body: JSON.stringify(data === undefined ? { action } : { action, data }),
    }));
    return { status: res.status, body: await res.json() };
  }

  beforeAll(async () => {
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' });
    await pool.query('CREATE DATABASE mail_queue_test');
    await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'mail_queue_test', multipleStatements: true, timezone: 'Z', dateStrings: true });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/lead-support-schema.sql']) {
      await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    }
    for (const [id, role] of [[admin, 'super_admin'], [head, 'sales_head']] as [string, string][]) {
      await pool.execute('INSERT INTO profiles (id,email,full_name,phone,is_active,joined_on) VALUES (?,?,?,?,1,?)', [id, `${id}@example.invalid`, role, '+919800000001', '2026-01-01']);
      await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)', [randomUUID(), id, role]);
      await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?,?,UTC_TIMESTAMP(6))', [id, `${id}@example.invalid`]);
      const s = createSession();
      tokens.set(id, s.token);
      await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)', [s.tokenHash, id, s.expiresAt]);
    }
    await pool.execute("INSERT INTO hostinger_lead_email_jobs (event_key,recipient,subject,body,status,attempts,sent_at) VALUES ('password-reset:aaa','arup@example.invalid','Reset your password','x','pending',0,NULL),('hr-leave:bbb','hr@example.invalid','Leave approved','x','sent',1,UTC_TIMESTAMP(6)),('lead:new:ccc','lead@example.invalid','New enquiry','x','failed',8,NULL)");
    handler = createAccountHandler({ pool, origin, consumeRateLimit: async () => true, sendEmail: async () => {} });
    plain = createAccountHandler({ pool, origin, consumeRateLimit: async () => true });
  });
  afterAll(async () => { if (pool) { await pool.query('DROP DATABASE mail_queue_test'); await pool.end(); } });

  it('shows the Super Admin the waiting, sent and failed counts with every recent mail', async () => {
    const r = await call(admin, 'mail-queue');
    expect(r.status).toBe(200);
    expect(r.body.configured).toBe(true);
    expect(r.body.tableMissing).toBe(false);
    expect(r.body.counts).toEqual({ pending: 1, sent: 1, failed: 1 });
    expect(r.body.jobs).toHaveLength(3);
    expect(r.body.jobs.map((j: { status: string }) => j.status).toSorted()).toEqual(['failed', 'pending', 'sent']);
    expect(r.body.jobs.find((j: { eventKey: string }) => j.eventKey === 'lead:new:ccc').attempts).toBe(8);
  });

  it('reports mail settings as missing when the server has no SMTP sender', async () => {
    const res = await plain(new Request(`${origin}/api/hostinger/account`, {
      method: 'POST',
      headers: { origin, cookie: `__Host-crm_session=${tokens.get(admin)}` },
      body: JSON.stringify({ action: 'mail-queue' }),
    }));
    expect(res.status).toBe(200);
    expect((await res.json()).configured).toBe(false);
  });

  it('refuses the queue to a head and to a signed-out browser', async () => {
    expect((await call(head, 'mail-queue')).status).toBe(403);
    expect((await call(null, 'mail-queue')).status).toBe(401);
    expect((await call(head, 'retry-mail-jobs')).status).toBe(403);
  });

  it('retries permanently failed mails and leaves sent ones untouched', async () => {
    expect((await call(admin, 'retry-mail-jobs')).body).toEqual({ retried: 1 });
    const after = (await call(admin, 'mail-queue')).body;
    expect(after.counts).toEqual({ pending: 2, sent: 1, failed: 0 });
    const retried = after.jobs.find((j: { eventKey: string }) => j.eventKey === 'lead:new:ccc');
    expect(retried.status).toBe('pending');
    expect(retried.attempts).toBe(0);
    expect(after.jobs.find((j: { eventKey: string }) => j.eventKey === 'hr-leave:bbb').status).toBe('sent');
  });

  it('says the mail table is not imported instead of failing the screen', async () => {
    await pool.query('DROP TABLE hostinger_lead_email_jobs');
    const r = await call(admin, 'mail-queue');
    expect(r.status).toBe(200);
    expect(r.body.tableMissing).toBe(true);
    expect(r.body.counts).toEqual({ pending: 0, sent: 0, failed: 0 });
    expect(r.body.jobs).toEqual([]);
  });
});
