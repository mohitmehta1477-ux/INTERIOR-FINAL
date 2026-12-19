import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { withTransaction } from './transaction.mjs';

const derive = promisify(scrypt);
const parameters = { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const roles = new Set(['super_admin', 'sales_head', 'sales_executive', 'customer', 'team_head', 'team_member', 'finance_head', 'finance_manager', 'finance_executive', 'hr_head', 'hr_executive', 'vendor']);
const digest = (token) => createHash('sha256').update(token).digest('hex');
const utc = (date) => date.toISOString().slice(0, 23).replace('T', ' ');

/** Node-only password foundation. No plaintext password is persisted or logged. */
export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 6 || Buffer.byteLength(password) > 1024) throw new Error('invalid-password-length');
  const salt = randomBytes(16);
  const key = await derive(password, salt, 64, parameters);
  return `scrypt$131072$8$1$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password, encoded) {
  if (typeof password !== 'string' || Buffer.byteLength(password) > 1024 || typeof encoded !== 'string') return false;
  const match = encoded.match(/^scrypt\$131072\$8\$1\$([a-f0-9]{32})\$([a-f0-9]{128})$/);
  if (!match) return false;
  const key = await derive(password, Buffer.from(match[1], 'hex'), 64, parameters);
  return timingSafeEqual(key, Buffer.from(match[2], 'hex'));
}

export function createSession(now = new Date()) {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: digest(token), expiresAt: new Date(now.getTime() + 8 * 60 * 60 * 1000) };
}

export function sessionCookie(token, expiresAt) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('invalid-session-token');
  return `__Host-crm_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Expires=${expiresAt.toUTCString()}`;
}

/** Request handlers must call this before any mutation; sessions alone do not prevent CSRF. */
export function assertSameOrigin(request, expectedOrigin) {
  const configured = new URL(expectedOrigin);
  if (configured.protocol !== 'https:') throw new Error('https-origin-required');
  const origin = request.headers.get('origin');
  // Accept the configured host and its www twin so desktop browsers that open the www address still work.
  const host = configured.hostname.replace(/^www\./, '');
  const allowed = new Set([configured.origin, `https://${host}`, `https://www.${host}`]);
  if (!origin || !allowed.has(origin)) throw new Error('request-origin-refused');
}

export function requireRole(actor, required) {
  if (!actor || !Array.isArray(actor.roles) || !actor.roles.some((role) => required.includes(role))) throw new Error('permission-denied');
  return actor;
}

export async function signIn(pool, email, password) {
  if (typeof email !== 'string' || email.length > 191 || typeof password !== 'string') throw new Error('sign-in-refused');
  const normalizedEmail = email.trim().toLowerCase();
  return withTransaction(pool, async (connection) => {
    const [users] = await connection.execute(
      'SELECT i.id, i.password_hash, i.email_verified_at, p.is_active FROM hostinger_identities i JOIN profiles p ON p.id = i.id WHERE i.email = ? FOR UPDATE', [normalizedEmail],
    );
    const user = users[0];
    if (!user || !user.is_active || !user.email_verified_at || !await verifyPassword(password, user.password_hash)) throw new Error('sign-in-refused');
    const session = createSession();
    await connection.execute('INSERT INTO hostinger_sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', [session.tokenHash, user.id, utc(session.expiresAt)]);
    return { userId: user.id, cookie: sessionCookie(session.token, session.expiresAt) };
  });
}

export async function resolveSession(pool, token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [users] = await pool.execute(
    'SELECT i.id, i.email, p.full_name FROM hostinger_sessions s JOIN hostinger_identities i ON i.id = s.user_id JOIN profiles p ON p.id = i.id WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > UTC_TIMESTAMP(6) AND p.is_active = 1 AND i.email_verified_at IS NOT NULL', [digest(token)],
  );
  const user = users[0];
  if (!user) return null;
  const [assignedRoles] = await pool.execute('SELECT role FROM user_roles WHERE user_id = ?', [user.id]);
  return { id: user.id, email: user.email, fullName: user.full_name, roles: assignedRoles.map((r) => r.role).filter((role) => roles.has(role)) };
}

export async function signOut(pool, token) {
  if (typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token)) await pool.execute('UPDATE hostinger_sessions SET revoked_at = UTC_TIMESTAMP(6) WHERE token_hash = ? AND revoked_at IS NULL', [digest(token)]);
  return '__Host-crm_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';
}

export async function revokeUserSessions(connection, userId) {
  await connection.execute('UPDATE hostinger_sessions SET revoked_at = UTC_TIMESTAMP(6) WHERE user_id = ? AND revoked_at IS NULL', [userId]);
}