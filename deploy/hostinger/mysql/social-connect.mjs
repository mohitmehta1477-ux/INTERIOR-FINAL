/** Node-only: connecting the company's real YouTube, Facebook and Instagram accounts.
 * A Super Admin saves the company's own Google and Meta app settings once, then signs in at the provider. The provider
 * sends the browser back with a one-time code; this server exchanges it, lets the Super Admin pick the channel, Page or
 * Instagram account, and stores the tokens sealed with SOCIAL_CREDENTIALS_KEY. Tokens never reach the browser or a URL. */
import { randomBytes, createHash } from 'node:crypto';
import { z } from 'zod';
import { resolveSession } from './auth.mjs';
import { withTransaction } from './transaction.mjs';
import { socialIso, socialScope, socialSqlDate } from './social.mjs';
import { credentialsKeyReady, decryptCredentials, encryptCredentials } from './social-credentials.mjs';
import { PlatformError, authorizationUrl, googleChannels, googleExchangeCode, metaExchangeCode, metaLongLivedToken, metaPageToken, metaPages, revokeAccess } from './social-platforms.mjs';

const platform = z.enum(['youtube', 'facebook', 'instagram']);
const provider = z.enum(['google', 'meta']);
export const providerOf = (name) => (name === 'youtube' ? 'google' : 'meta');
const digest = (value) => createHash('sha256').update(value).digest('hex');
const refuse = (code) => { throw new Error(code); };
const redirectUri = (origin, name) => `${origin}/api/public/hostinger-social-oauth/${name}`;
const STATE_MINUTES = 10, CHOOSE_MINUTES = 15, RENEW_DAYS = 15;

async function superAdmin(c, token) {
  const a = await socialScope(c, token);
  if (!a.superAdmin) refuse('permission-denied');
  return a;
}

async function app(c, name, env = process.env) {
  const [rows] = await c.execute('SELECT client_id,encrypted_secret FROM hostinger_social_apps WHERE provider = ?', [name]);
  if (!rows[0]) return null;
  return { clientId: rows[0].client_id, clientSecret: decryptCredentials(rows[0].encrypted_secret, env).secret };
}

/** The app settings as the Super Admin sees them: the ID, never the secret, and the address to register at the provider. */
export async function socialApps(pool, token, { origin }) {
  await superAdmin(pool, token);
  const [rows] = await pool.execute('SELECT provider,client_id,updated_at FROM hostinger_social_apps');
  return { encryptionReady: credentialsKeyReady(), apps: ['google', 'meta'].map((name) => { const row = rows.find((r) => r.provider === name); return { provider: name, clientId: row?.client_id ?? null, savedAt: socialIso(row?.updated_at), redirectUri: redirectUri(origin, name) }; }) };
}

export async function saveSocialApp(pool, token, input) {
  const d = z.object({ provider, clientId: z.string().trim().min(3).max(300), clientSecret: z.string().trim().min(6).max(2000) }).strict().parse(input);
  const a = await superAdmin(pool, token);
  const sealed = encryptCredentials({ secret: d.clientSecret });
  await pool.execute('INSERT INTO hostinger_social_apps (provider,client_id,encrypted_secret,updated_by) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE client_id=VALUES(client_id),encrypted_secret=VALUES(encrypted_secret),updated_by=VALUES(updated_by),updated_at=UTC_TIMESTAMP(6)', [d.provider, d.clientId, sealed, a.id]);
  return { saved: true };
}

/** Step 1: the address of the provider's sign-in page, tied to this Super Admin by a one-time value that lasts ten minutes. */
export async function startSocialConnect(pool, token, input, { origin }) {
  const d = z.object({ platform }).strict().parse(input);
  const a = await superAdmin(pool, token);
  if (!credentialsKeyReady()) refuse('social-encryption-required');
  const settings = await app(pool, providerOf(d.platform));
  if (!settings) refuse('social-app-missing');
  const state = randomBytes(32).toString('base64url');
  await pool.execute('DELETE FROM hostinger_social_oauth_states WHERE expires_at < UTC_TIMESTAMP(6) OR (user_id = ? AND platform = ?)', [a.id, d.platform]);
  await pool.execute('INSERT INTO hostinger_social_oauth_states (state_hash,platform,user_id,expires_at) VALUES (?,?,?,TIMESTAMPADD(MINUTE,?,UTC_TIMESTAMP(6)))', [digest(state), d.platform, a.id, STATE_MINUTES]);
  return { url: authorizationUrl(d.platform, { clientId: settings.clientId, redirectUri: redirectUri(origin, providerOf(d.platform)), state }) };
}

async function grantFor(name, f, settings, code, origin) {
  const exchange = { ...settings, code, redirectUri: redirectUri(origin, providerOf(name)) };
  if (name === 'youtube') {
    const tokens = await googleExchangeCode(f, exchange);
    if (!tokens.refreshToken) return { problem: 'no-refresh' };
    const options = await googleChannels(f, tokens.accessToken);
    return { grant: { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, expiresAt: null, options } };
  }
  const { userToken, expiresAt } = await metaExchangeCode(f, exchange);
  const pages = await metaPages(f, userToken);
  const options = name === 'facebook'
    ? pages.map((p) => ({ id: p.id, name: p.name, detail: p.instagram ? `Instagram: @${p.instagram.username}` : '', accessToken: p.accessToken, pageId: p.id }))
    : pages.filter((p) => p.instagram).map((p) => ({ id: p.instagram.id, name: `@${p.instagram.username}`, detail: `Facebook Page: ${p.name}`, accessToken: p.accessToken, pageId: p.id }));
  return { grant: { userToken, expiresAt, options } };
}

/** Step 2: the provider sent the browser back. Returns where to send it next; the result is a short word, never a token.
 * The one-time value must exist, be unexpired and belong to the Super Admin whose session this browser holds. */
export async function completeSocialConnect(pool, token, input, { origin, fetch: f }) {
  const back = (name, result) => `${origin}/social-media?${new URLSearchParams({ tab: 'settings', connect: name, result })}`;
  const state = typeof input.state === 'string' && /^[A-Za-z0-9_-]{43}$/.test(input.state) ? input.state : null;
  const actor = await resolveSession(pool, token);
  if (!actor) return back('account', 'signed-out');
  if (!state) return back('account', 'expired');
  const [rows] = await pool.execute('SELECT platform,user_id FROM hostinger_social_oauth_states WHERE state_hash = ? AND expires_at > UTC_TIMESTAMP(6) AND encrypted_grant IS NULL', [digest(state)]);
  const row = rows[0];
  if (!row || row.user_id !== actor.id || !actor.roles.includes('super_admin') || providerOf(row.platform) !== input.provider) return back(row?.platform ?? 'account', 'expired');
  const drop = () => pool.execute('DELETE FROM hostinger_social_oauth_states WHERE state_hash = ?', [digest(state)]);
  if (typeof input.code !== 'string' || !input.code || input.code.length > 4000) { await drop(); return back(row.platform, input.error ? 'denied' : 'failed'); }
  try {
    const settings = await app(pool, providerOf(row.platform));
    if (!settings) { await drop(); return back(row.platform, 'failed'); }
    const { grant, problem } = await grantFor(row.platform, f, settings, input.code, origin);
    if (problem || !grant.options.length) { await drop(); return back(row.platform, problem ?? 'no-accounts'); }
    // The one-time value is used up here: the same row now holds the sealed tokens until an account is chosen.
    const [used] = await pool.execute('UPDATE hostinger_social_oauth_states SET encrypted_grant = ?, expires_at = TIMESTAMPADD(MINUTE,?,UTC_TIMESTAMP(6)) WHERE state_hash = ? AND encrypted_grant IS NULL', [encryptCredentials({ ...grant, clientId: settings.clientId, clientSecret: settings.clientSecret }), CHOOSE_MINUTES, digest(state)]);
    return back(row.platform, used.affectedRows ? 'choose' : 'expired');
  } catch (error) {
    await drop();
    // Only the short category is kept; the provider's own text and the code are never logged or returned.
    console.error('hostinger social connect:', row.platform, error instanceof PlatformError ? error.category : 'failed');
    return back(row.platform, 'failed');
  }
}

async function pendingGrant(c, userId, name, lock = false) {
  const [rows] = await c.execute(`SELECT state_hash,encrypted_grant FROM hostinger_social_oauth_states WHERE user_id = ? AND platform = ? AND encrypted_grant IS NOT NULL AND expires_at > UTC_TIMESTAMP(6) ORDER BY created_at DESC LIMIT 1${lock ? ' FOR UPDATE' : ''}`, [userId, name]);
  return rows[0] ? { hash: rows[0].state_hash, grant: decryptCredentials(rows[0].encrypted_grant) } : null;
}

/** Step 3: the channels, Pages or Instagram accounts the sign-in gave access to, for the Super Admin to pick one. */
export async function socialConnectOptions(pool, token, input) {
  const d = z.object({ platform }).strict().parse(input);
  const a = await superAdmin(pool, token);
  const pending = await pendingGrant(pool, a.id, d.platform);
  return { options: (pending?.grant.options ?? []).map((o) => ({ id: o.id, name: o.name, detail: o.detail ?? '' })) };
}

/** Step 4: stores the chosen account. Only an account the provider listed for this sign-in can be chosen. */
export async function chooseSocialAccount(pool, token, input) {
  const d = z.object({ platform, extra:z.boolean().optional(), accountId: z.string().trim().min(1).max(200) }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await superAdmin(c, token);
    const pending = await pendingGrant(c, a.id, d.platform, true);
    const chosen = pending?.grant.options.find((o) => o.id === d.accountId);
    if (!chosen) refuse('social-connect-expired');
    const g = pending.grant;
    const credentials = d.platform === 'youtube'
      ? { platform: d.platform, accountId: chosen.id, accessToken: g.accessToken, refreshToken: g.refreshToken, clientId: g.clientId, clientSecret: g.clientSecret }
      : { platform: d.platform, accountId: chosen.id, accessToken: chosen.accessToken, pageId: chosen.pageId, userToken: g.userToken, clientId: g.clientId, clientSecret: g.clientSecret, refreshToken: '' };
    if(d.extra){
      const [primary]=await c.execute("SELECT account_id FROM hostinger_social_accounts WHERE platform=? FOR UPDATE",[d.platform]);
      if(!primary[0]||primary[0].account_id===chosen.id)refuse('social-account-missing');
      await c.execute('INSERT INTO ihe_channels(platform,account_id,account_name,encrypted_credentials,expires_at) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE account_name=VALUES(account_name),encrypted_credentials=VALUES(encrypted_credentials),expires_at=VALUES(expires_at),checked_at=NULL',[d.platform,chosen.id,chosen.name,encryptCredentials(credentials),g.expiresAt?socialSqlDate(g.expiresAt):null]);
    }else{
    await c.execute('DELETE FROM ihe_channels WHERE platform=? AND account_id=?',[d.platform,chosen.id]);
    await c.execute('INSERT INTO hostinger_social_accounts (platform,account_id,encrypted_credentials,updated_by) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE account_id=VALUES(account_id),encrypted_credentials=VALUES(encrypted_credentials),updated_by=VALUES(updated_by),updated_at=UTC_TIMESTAMP(6)', [d.platform, chosen.id, encryptCredentials(credentials), a.id]);
    await c.execute("INSERT INTO hostinger_social_connections (platform,account_name,method,token_expires_at,connected_by) VALUES (?,?,'oauth',?,?) ON DUPLICATE KEY UPDATE account_name=VALUES(account_name),method='oauth',token_expires_at=VALUES(token_expires_at),connected_by=VALUES(connected_by),connected_at=UTC_TIMESTAMP(6),last_sync_at=NULL,last_error=NULL,needs_reconnect=0,renewed_at=NULL", [d.platform, chosen.name, g.expiresAt ? socialSqlDate(g.expiresAt) : null, a.id]);
    }
    await c.execute('DELETE FROM hostinger_social_oauth_states WHERE state_hash = ?', [pending.hash]);
    await c.execute('INSERT INTO audit_logs (id, actor_id, entity_type, entity_id, action, field_name, new_value) VALUES (UUID(), ?, ?, ?, ?, ?, ?)', [a.id, 'social_account', d.platform, 'update', 'connected', chosen.id]);
    return { connected: true, accountName: chosen.name };
  });
}

/** Removes the account here and asks the provider to withdraw its access. Queued posts for it stop with "account missing". */
export async function disconnectSocialAccount(pool, token, input, { fetch: f }) {
  const d = z.object({ platform }).strict().parse(input);
  const a = await superAdmin(pool, token);
  const [rows] = await pool.execute('SELECT encrypted_credentials FROM hostinger_social_accounts WHERE platform = ?', [d.platform]);
  let credentials = null;
  if (rows[0]) { try { credentials = decryptCredentials(rows[0].encrypted_credentials); } catch { credentials = null; } }
  await withTransaction(pool, async (c) => {
    await c.execute('DELETE FROM hostinger_social_accounts WHERE platform = ?', [d.platform]);
    await c.execute('DELETE FROM hostinger_social_connections WHERE platform = ?', [d.platform]);
    await c.execute('DELETE FROM hostinger_social_oauth_states WHERE platform = ?', [d.platform]);
    await c.execute('INSERT INTO audit_logs (id, actor_id, entity_type, entity_id, action, field_name, new_value) VALUES (UUID(), ?, ?, ?, ?, ?, ?)', [a.id, 'social_account', d.platform, 'delete', 'disconnected', '']);
  });
  // Facebook and Instagram can share one Meta sign-in: its access is withdrawn only when neither still uses it.
  const [others] = d.platform === 'youtube' ? [[]] : await pool.execute("SELECT platform FROM hostinger_social_accounts WHERE platform IN ('facebook','instagram')");
  const [extra]=await pool.execute("SELECT 1 FROM ihe_channels LIMIT 1");
  const revoked = credentials && !extra.length && !others.length ? await revokeAccess(d.platform, f, credentials) : false;
  return { disconnected: true, revoked };
}

/** Records how the last contact with a platform went, for the status line. An "auth" answer means Reconnect is needed. */
export async function noteSocialSync(c, name, category = null) {
  try {
    await c.execute('UPDATE hostinger_social_connections SET last_sync_at = IF(? IS NULL, UTC_TIMESTAMP(6), last_sync_at), last_error = ?, needs_reconnect = IF(? IS NULL, 0, IF(? = \'auth\', 1, needs_reconnect)) WHERE platform = ?', [category, category, category, category, name]);
  } catch (error) { if (error?.code !== 'ER_NO_SUCH_TABLE') throw error; }
}

/** Renews Meta connections before they run out (Google renews itself on every use through its refresh token). */
export async function renewSocialTokens(pool, { fetch: f, env = process.env, now = new Date() }) {
  const results = [];
  try {
    if (!credentialsKeyReady(env)) return { ready: false, results };
    const [due] = await pool.execute("SELECT k.platform,a.encrypted_credentials FROM hostinger_social_connections k JOIN hostinger_social_accounts a ON a.platform=k.platform WHERE k.method='oauth' AND k.platform IN ('facebook','instagram') AND k.needs_reconnect = 0 AND k.token_expires_at IS NOT NULL AND k.token_expires_at < TIMESTAMPADD(DAY,?,?) AND (k.renewed_at IS NULL OR k.renewed_at < TIMESTAMPADD(HOUR,-24,?))", [RENEW_DAYS, socialSqlDate(now.toISOString()), socialSqlDate(now.toISOString())]);
    for (const row of due) {
      try {
        const credentials = decryptCredentials(row.encrypted_credentials, env);
        const { userToken, expiresAt } = await metaLongLivedToken(f, { clientId: credentials.clientId, clientSecret: credentials.clientSecret, token: credentials.userToken }, now);
        const accessToken = await metaPageToken(f, credentials.pageId, userToken);
        await pool.execute('UPDATE hostinger_social_accounts SET encrypted_credentials = ?, updated_at = UTC_TIMESTAMP(6) WHERE platform = ?', [encryptCredentials({ ...credentials, userToken, accessToken }, env), row.platform]);
        await pool.execute('UPDATE hostinger_social_connections SET token_expires_at = ?, renewed_at = ?, last_error = NULL WHERE platform = ?', [expiresAt ? socialSqlDate(expiresAt) : null, socialSqlDate(now.toISOString()), row.platform]);
        results.push({ platform: row.platform, ok: true });
      } catch (error) {
        const category = error instanceof PlatformError ? error.category : 'refused';
        // A refused renewal is tried again tomorrow; an "auth" answer needs a person to press Reconnect.
        await pool.execute("UPDATE hostinger_social_connections SET renewed_at = ?, last_error = ?, needs_reconnect = IF(? = 'auth', 1, needs_reconnect) WHERE platform = ?", [socialSqlDate(now.toISOString()), category, category, row.platform]);
        console.error('hostinger social renewal:', row.platform, category);
        results.push({ platform: row.platform, ok: false, reason: category });
      }
    }
    return { ready: true, results };
  } catch (error) {
    if (error?.code === 'ER_NO_SUCH_TABLE') return { ready: false, results, tablesMissing: true };
    throw error;
  }
}
