import { describe, expect, it, vi } from 'vitest';
import { listTeam, setEmployeePassword, setupSuperAdmin } from '../../deploy/hostinger/mysql/accounts.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';

const adminId = '00000000-0000-4000-8000-000000000001';
const SETUP = 'a-private-setup-code-of-24+chars';

function db(opts: { role?: string; identity?: boolean; superAdmin?: boolean } = {}) {
  const { role = 'super_admin', identity = false, superAdmin = true } = opts;
  const execute = vi.fn(async (sql: string) => {
    if (sql.includes('FROM hostinger_sessions')) return [[{ id: adminId, email: 'a@example.invalid', full_name: 'A' }]];
    if (sql.startsWith('SELECT role FROM user_roles WHERE user_id')) return [[{ role: superAdmin ? role : 'sales_executive' }]];
    if (sql.includes('SELECT id, email FROM profiles')) return [[{ id: adminId, email: 'a@example.invalid' }]];
    if (sql.includes('SELECT id FROM profiles WHERE id')) return [[{ id: adminId }]];
    if (sql.includes('SELECT email FROM profiles WHERE id')) return [[{ email: 'Staff@Example.invalid ' }]];
    if (sql.includes('SELECT id FROM hostinger_identities')) return [identity ? [{ id: adminId }] : []];
    if (sql.includes('FROM profiles p WHERE p.is_active = 1 ORDER BY')) return [[{ id: adminId, full_name: 'A', email: 'a@example.invalid', phone: '9876543210', is_active: 1, manager_locked: 0 }]];
    if (sql.startsWith('SELECT user_id, role FROM user_roles')) return [[{ user_id: adminId, role }]];
    return [[]];
  });
  const connection = { execute, beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() };
  return { execute, getConnection: vi.fn().mockResolvedValue(connection), connection };
}
const inserts = (pool: ReturnType<typeof db>) => pool.execute.mock.calls.filter(([sql]) => sql.startsWith('INSERT INTO hostinger_identities'));

describe('Hostinger step 1: login setup and staff directory', () => {
  it('sets up the first login for an existing Super Admin with the correct setup code', async () => {
    const pool = db();
    await expect(setupSuperAdmin(pool, SETUP, { setupToken: SETUP, email: 'A@example.invalid', password: 'any-pass' })).resolves.toEqual({ ok: true });
    expect(inserts(pool)).toHaveLength(1);
  });
  it('refuses a wrong setup code', async () => {
    const pool = db();
    await expect(setupSuperAdmin(pool, SETUP, { setupToken: 'wrong', email: 'a@example.invalid', password: 'any-pass' })).rejects.toThrow('setup-refused');
    expect(pool.getConnection).not.toHaveBeenCalled();
  });
  it('is disabled when no setup code is configured on the server', async () => {
    await expect(setupSuperAdmin(db(), '', { setupToken: '', email: 'a@example.invalid', password: 'any-pass' })).rejects.toThrow('setup-disabled');
  });
  it('refuses setup for someone who is not a Super Admin', async () => {
    const pool = db({ superAdmin: false });
    await expect(setupSuperAdmin(pool, SETUP, { setupToken: SETUP, email: 'a@example.invalid', password: 'any-pass' })).rejects.toThrow('setup-refused');
    expect(inserts(pool)).toHaveLength(0);
  });
  it('cannot be reused once the Super Admin login exists', async () => {
    const pool = db({ identity: true });
    await expect(setupSuperAdmin(pool, SETUP, { setupToken: SETUP, email: 'a@example.invalid', password: 'any-pass' })).rejects.toThrow('setup-already-done');
  });
  it('creates a login for an imported employee when an admin sets their password', async () => {
    const pool = db({ identity: false });
    await expect(setEmployeePassword(pool, createSession().token, { userId: adminId, password: 'any-pass' })).resolves.toEqual({ ok: true });
    const [[, params]] = inserts(pool);
    expect(params[1]).toBe('staff@example.invalid');
  });
  it('staff directory never reads personal numbers', async () => {
    const pool = db({ role: 'sales_executive' });
    const team = await listTeam(pool, createSession().token);
    expect(team[0].roles).toEqual(['sales_executive']);
    expect(pool.execute.mock.calls.some(([sql]) => sql.includes('personal_phone'))).toBe(false);
  });
  it('customers get no staff directory', async () => {
    const pool = db({ role: 'customer' });
    await expect(listTeam(pool, createSession().token)).resolves.toEqual([]);
  });
});
