import { describe, expect, it, vi } from 'vitest';
import { createEmployee, listEmployees, setEmployeePassword, removeEmployee } from '../../deploy/hostinger/mysql/accounts.mjs';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';
import { normalizeEmployeePhone, isValidEmployeePhone } from '../../src/lib/crm/phone-validation.mjs';

const userId = '00000000-0000-4000-8000-000000000001';
function database(role = 'hr_head', failContacts = false) {
  const execute = vi.fn(async (sql: string) => {
    if (sql.includes('FROM hostinger_sessions')) return [[{ id: userId, email: 'test@example.invalid', full_name: 'Test' }]];
    if (sql.includes('SELECT role FROM user_roles')) return [[{ role }]];
    if (sql.includes('SELECT id FROM profiles WHERE id')) return [[{ id: userId }]];
    if (sql.includes('SELECT id FROM hostinger_identities')) return [[{ id: userId }]];
    if (failContacts && sql.includes('INSERT INTO employee_personal_contacts')) throw new Error('contact-write-failed');
    return [[]];
  });
  const connection = { execute, beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() };
  return { execute, getConnection: vi.fn().mockResolvedValue(connection), connection };
}

describe('Hostinger independent account operations', () => {
  it('requires both personal and professional numbers', async () => {
    const pool = database();
    await expect(createEmployee(pool, createSession().token, { email: 'test@example.invalid', password: 'sample-password', fullName: 'Test', phone: '9876543210' })).rejects.toThrow();
    expect(pool.getConnection).not.toHaveBeenCalled();
  });
  it('uses the same 10–13 digit normalization for both contacts', () => {
    expect(normalizeEmployeePhone('+91 98765-43210')).toBe('+919876543210');
    expect(isValidEmployeePhone('123456789')).toBe(false);
    expect(isValidEmployeePhone('12345678901234')).toBe(false);
    expect(isValidEmployeePhone('+919876543210')).toBe(true);
  });
  it('refuses sales access to personal employee contacts', async () => {
    const pool = database('sales_head');
    await expect(listEmployees(pool, createSession().token)).rejects.toThrow('permission-denied');
    expect(pool.execute.mock.calls.some(([sql]) => sql.includes('personal_phone'))).toBe(false);
  });
  it('rolls back all employee writes when personal contact persistence fails', async () => {
    const pool = database('hr_head', true);
    await expect(createEmployee(pool, createSession().token, { email: 'test@example.invalid', password: 'sample-password', fullName: 'Test', phone: '9876543210', personalPhone: '9876543211' })).rejects.toThrow('contact-write-failed');
    expect(pool.connection.rollback).toHaveBeenCalledOnce();
    expect(pool.connection.commit).not.toHaveBeenCalled();
    expect(pool.connection.release).toHaveBeenCalledOnce();
  });
  it('revokes existing sessions when an admin changes the password', async () => {
    const pool = database('super_admin');
    await expect(setEmployeePassword(pool, createSession().token, { userId, password: 'sample-password' })).resolves.toEqual({ ok: true });
    expect(pool.execute.mock.calls.some(([sql]) => sql.startsWith('UPDATE hostinger_sessions SET revoked_at'))).toBe(true);
    expect(pool.connection.commit).toHaveBeenCalledOnce();
  });
  it('removes employee access and revokes sessions', async () => {
    const pool = database('hr_head');
    await expect(removeEmployee(pool, createSession().token, { userId: '00000000-0000-4000-8000-000000000002' })).resolves.toEqual({ ok: true });
    expect(pool.execute.mock.calls.some(([sql]) => sql.startsWith('UPDATE profiles SET is_active = 0'))).toBe(true);
    expect(pool.execute.mock.calls.some(([sql]) => sql.startsWith('UPDATE hostinger_sessions SET revoked_at'))).toBe(true);
  });
  it('refuses deleting your own account', async () => {
    await expect(removeEmployee(database('super_admin'), createSession().token, { userId })).rejects.toThrow('self-delete-refused');
  });
  it('rejects browser-provided roles on employee creation', async () => {
    const pool = database();
    await expect(createEmployee(pool, createSession().token, { email: 'test@example.invalid', password: 'sample-password', fullName: 'Test', phone: '9876543210', personalPhone: '9876543211', role: 'super_admin' })).rejects.toThrow();
    expect(pool.execute).not.toHaveBeenCalled();
  });
  it('rejects cross-origin account changes before accessing the database', async () => {
    const pool = database();
    const handler = createAccountHandler({ pool, origin: 'https://crm.example.invalid', consumeRateLimit: vi.fn().mockResolvedValue(true) });
    const response = await handler(new Request('https://crm.example.invalid/account', { method: 'POST', headers: { origin: 'https://other.example.invalid' }, body: '{}' }));
    expect(response.status).toBe(403);
    expect(pool.execute).not.toHaveBeenCalled();
  });
  it('requires an explicit durable rate limiter', () => {
    expect(() => createAccountHandler({ pool: database(), origin: 'https://crm.example.invalid' })).toThrow('durable-rate-limiter-required');
  });
});