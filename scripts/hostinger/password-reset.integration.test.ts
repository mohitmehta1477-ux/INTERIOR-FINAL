import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { hashPassword, createSession } from '../../deploy/hostinger/mysql/auth.mjs';
import { createEmailDispatcher } from '../../deploy/hostinger/mysql/email-dispatcher.mjs';

const socketPath = process.env.HOSTINGER_TEST_SOCKET;
describe.skipIf(!socketPath)('Hostinger email password reset on isolated MySQL', () => {
  let pool: mysql.Pool, handler: (r: Request) => Promise<Response>;
  const origin = 'https://crm.example.invalid';
  const staff = randomUUID(), customer = randomUUID(), inactive = randomUUID();
  const sent: { recipient: string; body: string }[] = [];
  let staffSession = '';
  async function call(action: string, data?: unknown, cookie = '') {
    const res = await handler(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin, cookie }, body: JSON.stringify({ action, data }) }));
    return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie') };
  }
  async function latestLink(email: string) {
    for (let i = 0; i < 50; i++) {
      const [rows] = await pool.query<mysql.RowDataPacket[]>("SELECT body FROM hostinger_lead_email_jobs WHERE recipient=? AND event_key LIKE 'password-reset:%' ORDER BY created_at DESC LIMIT 1", [email]);
      const m = rows[0] && /\/password-reset\/([a-f0-9]{64})/.exec(rows[0].body);
      if (m) return m[1];
      await new Promise((r) => setTimeout(r, 20));
    }
    return null;
  }
  beforeAll(async () => {
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('CREATE DATABASE password_reset_test'); await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'password_reset_test', multipleStatements: true, timezone: 'Z', dateStrings: true });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/all-additive-tables.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    const hash = await hashPassword('oldpass1');
    for (const [id, email, role, active] of [[staff, 'staff@example.invalid', 'sales_executive', 1], [customer, 'cust@example.invalid', 'customer', 1], [inactive, 'gone@example.invalid', 'team_member', 0]] as const) {
      await pool.execute('INSERT INTO profiles (id,email,full_name,is_active,joined_on) VALUES (?,?,?,?,?)', [id, email, `User ${role}`, active, '2026-11-01']);
      await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)', [randomUUID(), id, role]);
      await pool.execute('INSERT INTO hostinger_identities (id,email,password_hash,email_verified_at) VALUES (?,?,?,UTC_TIMESTAMP(6))', [id, email, hash]);
    }
    const s = createSession(); staffSession = `__Host-crm_session=${s.token}`;
    await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)', [s.tokenHash, staff, s.expiresAt]);
    handler = createAccountHandler({ pool, origin, consumeRateLimit: async () => true, sendEmail: async (job: { recipient: string; body: string }) => { sent.push(job); } });
  });
  afterAll(async () => { if (pool) { await pool.query('DROP DATABASE password_reset_test'); await pool.end(); } });

  it('gives the same reply for known, unknown and deactivated emails and only emails real active accounts', async () => {
    const known = await call('request-password-reset', { email: 'STAFF@example.invalid' });
    const unknown = await call('request-password-reset', { email: 'nobody@example.invalid' });
    const gone = await call('request-password-reset', { email: 'gone@example.invalid' });
    expect([known.status, unknown.status, gone.status]).toEqual([200, 200, 200]);
    expect(known.body).toEqual(unknown.body);
    expect(gone.body).toEqual(unknown.body);
    expect(await latestLink('staff@example.invalid')).toMatch(/^[a-f0-9]{64}$/);
    const [jobs] = await pool.query<mysql.RowDataPacket[]>("SELECT recipient FROM hostinger_lead_email_jobs WHERE recipient IN ('nobody@example.invalid','gone@example.invalid')");
    expect(jobs).toHaveLength(0);
  });

  it('sends the reset email immediately instead of waiting for the scheduled job', async () => {
    for (let i = 0; i < 50 && !sent.some((j) => j.recipient === 'staff@example.invalid'); i++) await new Promise((r) => setTimeout(r, 20));
    expect(sent.some((j) => j.recipient === 'staff@example.invalid' && j.body.includes('/password-reset/'))).toBe(true);
  });

  it('staff link sets the new password once, signs out old sessions and the old password stops working', async () => {
    const token = (await latestLink('staff@example.invalid'))!;
    expect((await call('session', undefined, staffSession)).status).toBe(200);
    expect((await call('complete-password-reset', { token, password: 'newpass1' })).status).toBe(200);
    expect((await call('session', undefined, staffSession)).status).toBe(401);
    expect((await call('complete-password-reset', { token, password: 'again123' })).status).toBe(410);
    expect((await call('sign-in', { email: 'staff@example.invalid', password: 'oldpass1' })).status).toBe(401);
    expect((await call('sign-in', { email: 'staff@example.invalid', password: 'newpass1' })).status).toBe(200);
  });

  it('customers can reset by email too', async () => {
    await call('request-password-reset', { email: 'cust@example.invalid' });
    const token = (await latestLink('cust@example.invalid'))!;
    expect((await call('complete-password-reset', { token, password: 'custnew1' })).status).toBe(200);
    expect((await call('sign-in', { email: 'cust@example.invalid', password: 'custnew1' })).status).toBe(200);
  });

  it('a link older than 60 minutes is refused', async () => {
    await call('request-password-reset', { email: 'cust@example.invalid' });
    const token = (await latestLink('cust@example.invalid'))!;
    await pool.execute('UPDATE hostinger_password_resets SET expires_at=TIMESTAMPADD(MINUTE,-1,UTC_TIMESTAMP(6)) WHERE user_id=?', [customer]);
    expect((await call('complete-password-reset', { token, password: 'late1234' })).status).toBe(410);
  });

  it('a newer request replaces the older link', async () => {
    await call('request-password-reset', { email: 'cust@example.invalid' });
    const first = (await latestLink('cust@example.invalid'))!;
    await new Promise((r) => setTimeout(r, 5));
    await call('request-password-reset', { email: 'cust@example.invalid' });
    const second = (await latestLink('cust@example.invalid'))!;
    expect(second).not.toBe(first);
    expect((await call('complete-password-reset', { token: first, password: 'stale123' })).status).toBe(410);
    expect((await call('complete-password-reset', { token: second, password: 'fresh123' })).status).toBe(200);
  });

  it('recovers a pending Forgot password mail after SMTP becomes available without an external scheduler', async () => {
    const withoutSMTP = createAccountHandler({ pool, origin, consumeRateLimit: async () => true });
    const response = await withoutSMTP(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin }, body: JSON.stringify({ action: 'request-password-reset', data: { email: 'staff@example.invalid' } }) }));
    expect(response.status).toBe(200);
    const [pending] = await pool.query<mysql.RowDataPacket[]>("SELECT event_key FROM hostinger_lead_email_jobs WHERE recipient='staff@example.invalid' AND status='pending' ORDER BY created_at DESC LIMIT 1");
    const job = pending[0];
    expect(job).toBeDefined();
    if (!job) throw new Error('Expected a pending password reset email');
    let accepted = 0;
    const dispatcher = createEmailDispatcher(pool, async (email: { event_key: string }) => { if (email.event_key === job['event_key']) accepted++; });
    try {
      await dispatcher.wake();
      const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT status FROM hostinger_lead_email_jobs WHERE event_key=?', [job['event_key']]);
      expect(rows[0]?.['status']).toBe('sent');
      expect(accepted).toBe(1);
      await dispatcher.wake();
      expect(accepted).toBe(1);
    } finally { dispatcher.stop(); }
  });

  it('a deactivated account cannot use an existing link', async () => {
    await call('request-password-reset', { email: 'cust@example.invalid' });
    const token = (await latestLink('cust@example.invalid'))!;
    await pool.execute('UPDATE profiles SET is_active=0 WHERE id=?', [customer]);
    expect((await call('complete-password-reset', { token, password: 'blocked1' })).status).toBe(410);
  });
});
