import { describe, expect, it, vi } from 'vitest';
import { createDatabaseRateLimiter } from '../../deploy/hostinger/mysql/rate-limit.mjs';

function pool(attemptsAfterUpsert: number, failFirst?: string) {
  let failed = false;
  const execute = vi.fn(async (sql: string) => {
    if (failFirst && !failed && sql.startsWith('INSERT')) { failed = true; throw Object.assign(new Error('x'), { code: failFirst }); }
    return sql.startsWith('SELECT') ? [[{ attempts: attemptsAfterUpsert }]] : [[]];
  });
  return { execute };
}
describe('durable account throttling', () => {
  it('refuses the 11th login attempt in a window', async () => {
    expect(await createDatabaseRateLimiter(pool(11))('login:test@example.invalid')).toBe(false);
  });
  it('allows the 10th login attempt', async () => {
    expect(await createDatabaseRateLimiter(pool(10))('login:test@example.invalid')).toBe(true);
  });
  it('uses one atomic upsert that resets expired windows', async () => {
    const database = pool(1);
    await createDatabaseRateLimiter(database)('actor:abc');
    const sql = database.execute.mock.calls[0][0];
    expect(sql).toContain('ON DUPLICATE KEY UPDATE');
    expect(sql).toContain('INTERVAL 15 MINUTE, 1, attempts + 1');
  });
  it('retries after a database deadlock instead of failing the request', async () => {
    const database = pool(1, 'ER_LOCK_DEADLOCK');
    expect(await createDatabaseRateLimiter(database)('actor:abc')).toBe(true);
    expect(database.execute.mock.calls.filter(([s]) => (s).startsWith('INSERT')).length).toBe(2);
  });
});
