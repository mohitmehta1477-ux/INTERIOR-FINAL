import { describe, expect, it, vi } from 'vitest';
import { hashPassword, verifyPassword, createSession, sessionCookie, resolveSession, requireRole, assertSameOrigin } from '../../deploy/hostinger/mysql/auth.mjs';

describe('isolated Hostinger auth foundation', () => {
  it('hashes passwords with independent salts and rejects the wrong password', async () => {
    const first = await hashPassword('test-password');
    const second = await hashPassword('test-password');
    expect(first).not.toBe(second);
    expect(await verifyPassword('test-password', first)).toBe(true);
    expect(await verifyPassword('wrong-password', first)).toBe(false);
  });
  it('does not store the bearer token as its database representation', () => {
    const session = createSession(new Date('2026-10-21T18:00:00Z'));
    expect(session.tokenHash).not.toBe(session.token);
    expect(session.tokenHash).toHaveLength(64);
    expect(session.expiresAt.toISOString()).toBe('2026-10-22T02:00:00.000Z');
    expect(sessionCookie(session.token, session.expiresAt)).toContain('HttpOnly; Secure; SameSite=Lax');
  });
  it('rejects non-session input without making a database call', async () => {
    const pool = { execute: vi.fn() };
    expect(await resolveSession(pool, 'forged-token')).toBeNull();
    expect(pool.execute).not.toHaveBeenCalled();
  });
  it('returns only roles read from the database and strips unknown role values', async () => {
    const pool = { execute: vi.fn().mockResolvedValueOnce([[{ id: 'user-id', email: 'test@example.invalid', full_name: 'Test' }]]).mockResolvedValueOnce([[{ role: 'customer' }, { role: 'made-up-admin' }]]) };
    const actor = await resolveSession(pool, createSession().token);
    expect(actor?.roles).toEqual(['customer']);
    expect(() => requireRole(actor, ['super_admin'])).toThrow('permission-denied');
  });
  it('rejects cross-origin mutation requests', () => {
    const request = new Request('https://crm.example.invalid/action', { method: 'POST', headers: { origin: 'https://attacker.example.invalid' } });
    expect(() => assertSameOrigin(request, 'https://crm.example.invalid')).toThrow('request-origin-refused');
  });
});