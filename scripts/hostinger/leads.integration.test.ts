import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createDatabaseRateLimiter } from '../../deploy/hostinger/mysql/rate-limit.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';

const socketPath = process.env.HOSTINGER_TEST_SOCKET;
describe.skipIf(!socketPath)('Hostinger leads against isolated MariaDB', () => {
  let pool: mysql.Pool;
  let handler: (request: Request) => Promise<Response>;
  const admin = randomUUID(), owner = randomUUID(), other = randomUUID(), head = randomUUID();
  const sessions = new Map<string, string>();
  let leadId = '';
  const input = { name: 'Synthetic enquiry', phone: '+91 98765 43210', email: 'synthetic@example.invalid', city: 'Delhi', project_type: 'full_home', budget: 12345.5, status: 'follow_up', source: 'Test', notes: null, next_follow_up: null, assigned_to: owner };
  async function call(actor: string, action: string, data?: unknown) {
    const response = await handler(new Request('https://crm.example.invalid/api/hostinger/account', { method: 'POST', headers: { origin: 'https://crm.example.invalid', cookie: `__Host-crm_session=${sessions.get(actor)}` }, body: JSON.stringify({ action, ...(data === undefined ? {} : { data }) }) }));
    return { status: response.status, body: await response.json() };
  }
  beforeAll(async () => {
    pool = mysql.createPool({ socketPath, user: 'root', timezone: 'Z', multipleStatements: true });
    await pool.query('CREATE DATABASE lead_test; USE lead_test');
    await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'lead_test', timezone: 'Z', multipleStatements: true });
    await pool.query(readFileSync('deploy/hostinger/mysql-baseline.sql', 'utf8'));
    await pool.query(readFileSync('deploy/hostinger/mysql/auth-schema.sql', 'utf8'));
    await pool.query(readFileSync('deploy/hostinger/mysql/rate-limit-schema.sql', 'utf8'));
    await pool.query(readFileSync('deploy/hostinger/mysql/lead-support-schema.sql', 'utf8'));
    for (const [id, role] of [[admin,'super_admin'],[owner,'sales_executive'],[other,'sales_executive'],[head,'sales_head']]) {
      await pool.execute('INSERT INTO profiles (id, email, full_name, is_active, joined_on) VALUES (?, ?, ?, 1, ?)', [id, `${id}@example.invalid`, 'Synthetic employee', '2026-11-02']);
      await pool.execute('INSERT INTO user_roles (id, user_id, role) VALUES (?, ?, ?)', [randomUUID(), id, role]);
      await pool.execute('INSERT INTO hostinger_identities (id, email, email_verified_at) VALUES (?, ?, UTC_TIMESTAMP(6))', [id, `${id}@example.invalid`]);
      const session = createSession(); sessions.set(id, session.token);
      await pool.execute('INSERT INTO hostinger_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', [session.tokenHash, id, session.expiresAt]);
    }
    handler = createAccountHandler({ pool, origin: 'https://crm.example.invalid', consumeRateLimit: createDatabaseRateLimiter(pool) });
  });
  afterAll(async () => { if (pool) { await pool.query('DROP DATABASE lead_test'); await pool.end(); } });
  it('creates and reads back the assigned lead with exact visible budget', async () => {
    const result = await call(admin, 'create-lead', input);
    expect(result.status).toBe(201); leadId = result.body.lead.id;
    expect(result.body.lead.assigned_to).toBe(owner);
    expect(result.body.lead.budget).toBe(12345.5);
    expect((await call(owner, 'leads')).body.leads.some((l: { id: string }) => l.id === leadId)).toBe(true);
  });
  it('blocks unrelated employees from reading and editing the lead', async () => {
    expect((await call(other, 'leads')).body.leads).toEqual([]);
    expect((await call(other, 'update-lead', { id: leadId, changes: { name: 'Unauthorized' } })).status).toBe(404);
  });
  it('permits duplicate enquiries and routes normalized duplicates to the original owner', async () => {
    const result = await call(other, 'create-lead', { ...input, phone: '9876543210', assigned_to: other });
    expect(result.status).toBe(201);
    expect(result.body.lead.assigned_to).toBe(owner);
    expect(result.body.lead.id).not.toBe(leadId);
  });
  it('records mandatory notes and changes the next follow-up atomically', async () => {
    const result = await call(owner, 'log-activity', { lead_id: leadId, activity_type: 'call', notes: 'Confirmed consultation', outcome: 'Interested', duration_minutes: null, nextFollowUp: '2026-11-05' });
    expect(result.status).toBe(201);
    expect(result.body.activity.user_id).toBe(owner);
    expect((await call(owner, 'leads')).body.leads.find((l: { id: string }) => l.id === leadId).next_follow_up).toBe('2026-11-05');
    expect((await call(owner, 'log-activity', { lead_id: leadId, activity_type: 'call', notes: ' ', outcome: null })).status).toBe(400);
  });
  it('Head reads the saved executive follow-up and can update date, outcome and notes from the same operation', async () => {
    const before = await call(head, 'leads');
    expect(before.body.leads.find((l: { id:string }) => l.id === leadId)?.next_follow_up).toBe('2026-11-05');
    const result = await call(head, 'log-activity', { lead_id:leadId,activity_type:'whatsapp',notes:'Customer requested a revised consultation date',outcome:'Rescheduled',duration_minutes:null,nextFollowUp:'2026-12-15' });
    expect(result.status).toBe(201);
    for (const actor of [owner,head]) {
      const saved = await call(actor, 'leads');
      expect(saved.body.leads.find((l: { id:string }) => l.id === leadId)?.next_follow_up).toBe('2026-12-15');
      const timeline = await call(actor,'activities',{ leadId });
      expect(timeline.body.activities).toContainEqual(expect.objectContaining({ user_id:head,notes:'Customer requested a revised consultation date',outcome:'Rescheduled' }));
    }
    // Preserve the earlier test's baseline for rollback checks.
    await pool.execute('UPDATE leads SET next_follow_up=? WHERE id=?',['2026-11-05',leadId]);
  });
  it('rejects manual qualification and unauthorized reassignment', async () => {
    expect((await call(owner, 'update-lead', { id: leadId, changes: { status: 'qualified' } })).status).toBe(403);
    expect((await call(owner, 'update-lead', { id: leadId, changes: { assigned_to: other } })).status).toBe(403);
  });
  it('rejects unsupported activity types and caller-supplied identity fields', async () => {
    expect((await call(owner, 'log-activity', { lead_id: leadId, activity_type: 'email', notes: 'Not allowed', outcome: null })).status).toBe(400);
    expect((await call(owner, 'create-lead', { ...input, user_id: admin })).status).toBe(400);
  });
  it('rolls back activity and follow-up when the audit write fails', async () => {
    await pool.query("CREATE TRIGGER fail_test_audit BEFORE INSERT ON audit_logs FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'synthetic failure'");
    const log = (await import('vitest')).vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect((await call(owner, 'log-activity', { lead_id: leadId, activity_type: 'whatsapp', notes: 'Should roll back', outcome: null, nextFollowUp: '2026-11-09' })).status).toBe(500);
      expect((await call(owner, 'leads')).body.leads.find((l: { id: string }) => l.id === leadId).next_follow_up).toBe('2026-11-05');
      expect((await call(owner, 'activities', { leadId })).body.activities.some((a: { notes: string }) => a.notes === 'Should roll back')).toBe(false);
    } finally { log.mockRestore(); await pool.query('DROP TRIGGER fail_test_audit'); }
  });
  it('serializes concurrent duplicate enquiries onto one original owner', async () => {
    const results = await Promise.all([call(admin, 'create-lead', { ...input, phone: '9998887776', email: 'concurrent@example.invalid', assigned_to: owner }), call(admin, 'create-lead', { ...input, phone: '+91 99988 87776', email: 'CONCURRENT@example.invalid', assigned_to: other })]);
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(results[0].body.lead.assigned_to).toBe(results[1].body.lead.assigned_to);
    expect(results[0].body.lead.id).not.toBe(results[1].body.lead.id);
  });
  it('requires a closure reason and freezes a dead lead until Super Admin reopens it', async () => {
    expect((await call(owner, 'update-lead', { id: leadId, changes: { status: 'lost' } })).status).toBe(400);
    expect((await call(owner, 'update-lead', { id: leadId, changes: { status: 'lost', notes: 'Marked dead — reason: No longer required' } })).status).toBe(200);
    expect((await call(owner, 'update-lead', { id: leadId, changes: { status: 'follow_up' } })).status).toBe(403);
    expect((await call(owner, 'log-activity', { lead_id: leadId, activity_type: 'call', notes: 'Should fail', outcome: null })).status).toBe(403);
    expect((await call(admin, 'update-lead', { id: leadId, changes: { status: 'follow_up' } })).status).toBe(200);
  });
  it('restricts deletion to Super Admin and retains the audit record', async () => {
    expect((await call(owner, 'delete-lead', { id: leadId })).status).toBe(403);
    expect((await call(admin, 'delete-lead', { id: leadId })).status).toBe(200);
    const [rows] = await pool.execute<mysql.RowDataPacket[]>('SELECT action FROM audit_logs WHERE entity_id = ? AND action = ?', [leadId, 'deleted']);
    expect(rows).toHaveLength(1);
  });
});