/** Node-only: email password reset for staff, vendors and customers with an established Hostinger login. */
import { randomBytes, createHash } from 'node:crypto';
import { z } from 'zod';
import { hashPassword, revokeUserSessions } from './auth.mjs';
import { withTransaction } from './transaction.mjs';
import { queueLeadEmail } from './lead-email.mjs';

const digest = (t) => createHash('sha256').update(t).digest('hex');
export const RESET_LINK_MINUTES = 60;
export const resetEmailSchema = z.object({ email: z.string().trim().email().max(191).transform((s) => s.toLowerCase()) }).strict();

/** Always resolves the same way for callers; returns the queued job key only for internal immediate delivery. */
export async function requestPasswordReset(pool, input, origin) {
  const { email } = resetEmailSchema.parse(input);
  return withTransaction(pool, async (c) => {
    // Touch the reset table first so a missing setup fails the same way for every email (no account discovery).
    await c.execute('SELECT 1 FROM hostinger_password_resets LIMIT 0');
    const [rows] = await c.execute('SELECT i.id, p.full_name FROM hostinger_identities i JOIN profiles p ON p.id=i.id WHERE i.email=? AND p.is_active=1 AND i.email_verified_at IS NOT NULL AND i.password_hash IS NOT NULL FOR UPDATE', [email]);
    const user = rows[0];
    if (!user) return { eventKey: null };
    const token = randomBytes(32).toString('hex');
    await c.execute('INSERT INTO hostinger_password_resets (user_id,token_hash,expires_at) VALUES (?,?,TIMESTAMPADD(MINUTE,?,UTC_TIMESTAMP(6))) ON DUPLICATE KEY UPDATE token_hash=VALUES(token_hash),expires_at=VALUES(expires_at),used_at=NULL,created_at=UTC_TIMESTAMP(6)', [user.id, digest(token), RESET_LINK_MINUTES]);
    const eventKey = `password-reset:${user.id}:${digest(token)}`;
    await queueLeadEmail(c, eventKey, email, 'Reset your password — Interior Home Expert', `Hello ${user.full_name ?? ''},\n\nWe received a request to reset your Interior Home Expert password. Set a new password here:\n${origin}/password-reset/${token}\n\nThis link works once and expires in ${RESET_LINK_MINUTES} minutes. If you did not ask for this, ignore this email — your password stays the same.\n\nInterior Home Expert`);
    return { eventKey };
  });
}

export async function completePasswordReset(pool, input) {
  const d = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/), password: z.string().min(6).max(1024) }).strict().parse(input);
  const hash = digest(d.token);
  const [valid] = await pool.execute('SELECT user_id FROM hostinger_password_resets WHERE token_hash=? AND used_at IS NULL AND expires_at>UTC_TIMESTAMP(6)', [hash]);
  if (!valid[0]) throw new Error('password-reset-unavailable');
  const encoded = await hashPassword(d.password);
  return withTransaction(pool, async (c) => {
    // Lock order matches sign-in/invitation: profile, identity, then link.
    const [people] = await c.execute('SELECT is_active FROM profiles WHERE id=? FOR UPDATE', [valid[0].user_id]);
    const [identities] = await c.execute('SELECT id,email_verified_at FROM hostinger_identities WHERE id=? FOR UPDATE', [valid[0].user_id]);
    const [links] = await c.execute('SELECT user_id FROM hostinger_password_resets WHERE token_hash=? AND used_at IS NULL AND expires_at>UTC_TIMESTAMP(6) FOR UPDATE', [hash]);
    if (!links[0] || !people[0]?.is_active || !identities[0]?.email_verified_at) throw new Error('password-reset-unavailable');
    await c.execute('UPDATE hostinger_identities SET password_hash=?,updated_at=UTC_TIMESTAMP(6) WHERE id=?', [encoded, links[0].user_id]);
    await c.execute('UPDATE hostinger_password_resets SET used_at=UTC_TIMESTAMP(6) WHERE token_hash=?', [hash]);
    await revokeUserSessions(c, links[0].user_id);
    return { ok: true };
  });
}

/** Best-effort immediate send of one queued job; failures stay queued for the scheduled retry handler. */
export async function sendQueuedEmailNow(pool, send, eventKey) {
  if (!send || !eventKey) return;
  try {
    await withTransaction(pool, async (c) => {
      const [rows] = await c.execute("SELECT * FROM hostinger_lead_email_jobs WHERE event_key=? AND status='pending' FOR UPDATE SKIP LOCKED", [eventKey]);
      if (!rows[0]) return;
      try {
        await send(rows[0]);
        await c.execute("UPDATE hostinger_lead_email_jobs SET status='sent',sent_at=UTC_TIMESTAMP(6),attempts=attempts+1 WHERE event_key=?", [eventKey]);
      } catch {
        await c.execute('UPDATE hostinger_lead_email_jobs SET attempts=attempts+1,available_at=TIMESTAMPADD(MINUTE,5,UTC_TIMESTAMP(6)) WHERE event_key=?', [eventKey]);
        console.error('hostinger password reset email: send-failed');
      }
    });
  } catch { console.error('hostinger password reset email: queue-unavailable'); }
}
