import { createHash } from 'node:crypto';

/** Shared across processes; raw email addresses and network addresses are not stored. */
export function createDatabaseRateLimiter(pool) {
  const consume = async (key) => {
    if (typeof key !== 'string' || key.length > 400) return false;
    const hash = createHash('sha256').update(key).digest('hex');
    const limit = key.startsWith('login:') ? 10 : key.startsWith('social-read:') ? 600 : 120;
    // One atomic upsert avoids the shared-to-exclusive lock upgrade that deadlocked parallel requests.
    const sql = 'INSERT INTO hostinger_rate_limits (key_hash, window_start, attempts) VALUES (?, UTC_TIMESTAMP(6), 1) '
      + 'ON DUPLICATE KEY UPDATE attempts = IF(window_start <= UTC_TIMESTAMP(6) - INTERVAL 15 MINUTE, 1, attempts + 1), '
      + 'window_start = IF(window_start <= UTC_TIMESTAMP(6) - INTERVAL 15 MINUTE, UTC_TIMESTAMP(6), window_start)';
    for (let attempt = 0; ; attempt += 1) {
      try {
        await pool.execute(sql, [hash]);
        const [rows] = await pool.execute('SELECT attempts FROM hostinger_rate_limits WHERE key_hash = ?', [hash]);
        if (!rows[0]) throw new Error('rate-limit-unavailable');
        return Number(rows[0].attempts) <= limit;
      } catch (error) {
        if (attempt < 3 && (error?.code === 'ER_LOCK_DEADLOCK' || error?.code === 'ER_LOCK_WAIT_TIMEOUT')) continue;
        throw error;
      }
    }
  };
  // A successful sign-in clears that email's counter so only wrong passwords count toward the lock.
  consume.reset = async (key) => {
    if (typeof key !== 'string' || key.length > 400) return;
    await pool.execute('DELETE FROM hostinger_rate_limits WHERE key_hash = ?', [createHash('sha256').update(key).digest('hex')]);
  };
  return consume;
}
const statusReads = new Set(['social-publishing', 'social-board', 'social-detail', 'social-upload-status', 'social-upload-limits', 'ads-campaign']);
const publishWrites = new Set(['social-queue-publish', 'social-retry-publish', 'social-cancel-publish', 'social-resolve-publish']);
export function actorKey(id, action) {
  if (action === 'social-studio') return 'social-studio:' + id;
  const group = statusReads.has(action) ? 'social-read' : publishWrites.has(action) ? 'social-publish' : 'actor';
  return group + ':' + id;
}
