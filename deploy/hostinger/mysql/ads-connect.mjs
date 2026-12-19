/** Node-only: connecting the company's Meta ad account and Google Ads account. It works like the YouTube and Facebook
 * connection and uses the same saved Google and Meta apps and the same return address: the Super Admin signs in at the
 * provider, picks the ad account, and the tokens are stored sealed with SOCIAL_CREDENTIALS_KEY. Google Ads also needs
 * the developer token Google issues to the company; it is saved sealed and never shown again. */
import { randomBytes, createHash } from 'node:crypto';
import { z } from 'zod';
import { resolveSession } from './auth.mjs';
import { withTransaction } from './transaction.mjs';
import { socialIso, socialScope, socialSqlDate } from './social.mjs';
import { credentialsKeyReady, decryptCredentials, encryptCredentials } from './social-credentials.mjs';
import { PlatformError, googleAccessToken, googleExchangeCode, metaExchangeCode, metaLongLivedToken, metaPages } from './social-platforms.mjs';
import { AdsError, googleAdsAuthUrl, googleAdsCustomers, metaAdAccounts, metaAdsAuthUrl } from './ads-platforms.mjs';
import { adsTableMissing } from './ads-task.mjs';
import { accountRows, removeAccounts, storeAccount, updateAccounts } from './ads-accounts.mjs';

const provider = z.enum(['meta', 'google']);
/** The name a sign-in in progress carries in the shared one-time table, so it never mixes with a YouTube or Facebook one. */
const stateName = (name) => `${name}_ads`;
const digest = (value) => createHash('sha256').update(value).digest('hex');
const refuse = (code) => { throw new Error(code); };
const redirectUri = (origin, name) => `${origin}/api/public/hostinger-social-oauth/${name}`;
const STATE_MINUTES = 10, CHOOSE_MINUTES = 15, RENEW_DAYS = 15;
const DEVELOPER_TOKEN = 'google_developer_token';

async function superAdmin(c, token) {
  const a = await socialScope(c, token);
  if (!a.superAdmin) refuse('permission-denied');
  return a;
}
async function app(c, name) {
  const [rows] = await c.execute('SELECT client_id,encrypted_secret FROM hostinger_social_apps WHERE provider = ?', [name]);
  return rows[0] ? { clientId: rows[0].client_id, clientSecret: decryptCredentials(rows[0].encrypted_secret).secret } : null;
}
/** A failure from the older shared calls reads like one from the ads calls. */
const asAdsError = (error) => (error instanceof PlatformError ? new AdsError(error.category) : error);

export async function developerToken(c) {
  const [rows] = await c.execute('SELECT encrypted_value FROM hostinger_ads_settings WHERE name = ?', [DEVELOPER_TOKEN]);
  return rows[0] ? decryptCredentials(rows[0].encrypted_value).value : null;
}

const shape = (row) => ({ accountId: row.account_id, accountName: row.account_name, currency: row.currency, connectedAt: socialIso(row.connected_at), tokenExpiresAt: socialIso(row.token_expires_at), lastSyncAt: socialIso(row.last_sync_at), lastError: row.last_error ?? null, needsReconnect: Boolean(row.needs_reconnect) });
const before = (value, limit) => new Date(socialIso(value)).getTime() < limit;

/** What the Super Admin sees: which ad accounts are connected and whether each app and the developer token are saved. Never a secret. */
export async function adsAccounts(pool, token, { origin }) {
  await superAdmin(pool, token);
  try {
    const rows = await accountRows(pool);
    const [apps] = await pool.execute('SELECT provider FROM hostinger_social_apps');
    const [settings] = await pool.execute('SELECT updated_at FROM hostinger_ads_settings WHERE name = ?', [DEVELOPER_TOKEN]);
    return {
      ready: true, encryptionReady: credentialsKeyReady(), developerTokenSavedAt: socialIso(settings[0]?.updated_at),
      providers: ['meta', 'google'].map((name) => {
        const mine = rows.filter((r) => r.provider === name).map(shape);
        // `account` is the first one, as before; `accounts` lists every authorised account of the platform.
        return { provider: name, appSaved: apps.some((a) => a.provider === name), redirectUri: redirectUri(origin, name), account: mine[0] ?? null, accounts: mine };
      }),
    };
  } catch (error) {
    if (adsTableMissing(error)) return { ready: false, encryptionReady: credentialsKeyReady(), developerTokenSavedAt: null, providers: [] };
    throw error;
  }
}

export async function saveDeveloperToken(pool, token, input) {
  const d = z.object({ developerToken: z.string().trim().min(10).max(200) }).strict().parse(input);
  const a = await superAdmin(pool, token);
  await pool.execute('INSERT INTO hostinger_ads_settings (name,encrypted_value,updated_by) VALUES (?,?,?) ON DUPLICATE KEY UPDATE encrypted_value=VALUES(encrypted_value),updated_by=VALUES(updated_by),updated_at=UTC_TIMESTAMP(6)', [DEVELOPER_TOKEN, encryptCredentials({ value: d.developerToken }), a.id]);
  return { saved: true };
}

/** Step 1: the address of the provider's sign-in page, tied to this Super Admin by a one-time value that lasts ten minutes. */
export async function startAdsConnect(pool, token, input, { origin }) {
  const d = z.object({ provider }).strict().parse(input);
  const a = await superAdmin(pool, token);
  if (!credentialsKeyReady()) refuse('social-encryption-required');
  const settings = await app(pool, d.provider);
  if (!settings) refuse('social-app-missing');
  if (d.provider === 'google' && !await developerToken(pool)) refuse('ads-token-missing');
  const state = randomBytes(32).toString('base64url');
  await pool.execute('DELETE FROM hostinger_social_oauth_states WHERE expires_at < UTC_TIMESTAMP(6) OR (user_id = ? AND platform = ?)', [a.id, stateName(d.provider)]);
  await pool.execute('INSERT INTO hostinger_social_oauth_states (state_hash,platform,user_id,expires_at) VALUES (?,?,?,TIMESTAMPADD(MINUTE,?,UTC_TIMESTAMP(6)))', [digest(state), stateName(d.provider), a.id, STATE_MINUTES]);
  const address = { clientId: settings.clientId, redirectUri: redirectUri(origin, d.provider), state };
  return { url: d.provider === 'google' ? googleAdsAuthUrl(address) : metaAdsAuthUrl(address) };
}

async function grantFor(c, name, f, settings, code, origin) {
  const exchange = { ...settings, code, redirectUri: redirectUri(origin, name) };
  if (name === 'google') {
    const tokens = await googleExchangeCode(f, exchange);
    if (!tokens.refreshToken) return { problem: 'no-refresh' };
    const options = await googleAdsCustomers(f, { accessToken: tokens.accessToken, developerToken: await developerToken(c) });
    return { grant: { refreshToken: tokens.refreshToken, expiresAt: null, options } };
  }
  const { userToken, expiresAt } = await metaExchangeCode(f, exchange);
  const options = (await metaAdAccounts(f, userToken)).filter((account) => account.active);
  const pages = (await metaPages(f, userToken)).map((p) => ({ id: p.id, name: p.name, accessToken: p.accessToken }));
  return { grant: { userToken, expiresAt, options, pages } };
}

/** Step 2: the provider sent the browser back. Returns where to send it next, or null when the one-time value does not
 * belong to an ad account sign-in (the YouTube / Facebook connection then handles it). Never returns or logs a token. */
export async function completeAdsConnect(pool, token, input, { origin, fetch: f }) {
  const state = typeof input.state === 'string' && /^[A-Za-z0-9_-]{43}$/.test(input.state) ? input.state : null;
  if (!state || (input.provider !== 'google' && input.provider !== 'meta')) return null;
  const name = input.provider;
  const [rows] = await pool.execute('SELECT user_id FROM hostinger_social_oauth_states WHERE state_hash = ? AND platform = ? AND expires_at > UTC_TIMESTAMP(6) AND encrypted_grant IS NULL', [digest(state), stateName(name)]);
  const row = rows[0];
  if (!row) return null;
  const back = (result) => `${origin}/social-media?${new URLSearchParams({ tab: 'settings', connect: stateName(name), result })}`;
  const actor = await resolveSession(pool, token);
  if (!actor) return back('signed-out');
  if (row.user_id !== actor.id || !actor.roles.includes('super_admin')) return back('expired');
  const drop = () => pool.execute('DELETE FROM hostinger_social_oauth_states WHERE state_hash = ?', [digest(state)]);
  if (typeof input.code !== 'string' || !input.code || input.code.length > 4000) { await drop(); return back(input.error ? 'denied' : 'failed'); }
  try {
    const settings = await app(pool, name);
    if (!settings) { await drop(); return back('failed'); }
    const { grant, problem } = await grantFor(pool, name, f, settings, input.code, origin);
    if (problem || !grant.options.length) { await drop(); return back(problem ?? 'no-accounts'); }
    const [used] = await pool.execute('UPDATE hostinger_social_oauth_states SET encrypted_grant = ?, expires_at = TIMESTAMPADD(MINUTE,?,UTC_TIMESTAMP(6)) WHERE state_hash = ? AND encrypted_grant IS NULL', [encryptCredentials({ ...grant, clientId: settings.clientId, clientSecret: settings.clientSecret }), CHOOSE_MINUTES, digest(state)]);
    return back(used.affectedRows ? 'choose' : 'expired');
  } catch (error) {
    await drop();
    const known = asAdsError(error);
    console.error('hostinger ads connect:', name, known instanceof AdsError ? known.category : 'failed');
    return back(known instanceof AdsError && known.category === 'permission' ? 'no-permission' : 'failed');
  }
}

async function pendingGrant(c, userId, name, lock = false) {
  const [rows] = await c.execute(`SELECT state_hash,encrypted_grant FROM hostinger_social_oauth_states WHERE user_id = ? AND platform = ? AND encrypted_grant IS NOT NULL AND expires_at > UTC_TIMESTAMP(6) ORDER BY created_at DESC LIMIT 1${lock ? ' FOR UPDATE' : ''}`, [userId, stateName(name)]);
  return rows[0] ? { hash: rows[0].state_hash, grant: decryptCredentials(rows[0].encrypted_grant) } : null;
}

/** Step 3: the ad accounts the sign-in gave access to. */
export async function adsConnectOptions(pool, token, input) {
  const d = z.object({ provider }).strict().parse(input);
  const a = await superAdmin(pool, token);
  const pending = await pendingGrant(pool, a.id, d.provider);
  return { options: (pending?.grant.options ?? []).map((o) => ({ id: o.id, name: o.name, detail: [o.currency, `ID ${o.id}`].filter(Boolean).join(' · ') })) };
}

/** Step 4: stores the chosen ad account. Only an account the provider listed for this sign-in can be chosen. */
export async function chooseAdsAccount(pool, token, input) {
  const d = z.object({ provider, accountId: z.string().trim().min(1).max(100) }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await superAdmin(c, token);
    const pending = await pendingGrant(c, a.id, d.provider, true);
    const chosen = pending?.grant.options.find((o) => o.id === d.accountId);
    if (!chosen) refuse('social-connect-expired');
    const g = pending.grant;
    const credentials = d.provider === 'google'
      ? { refreshToken: g.refreshToken, accessToken: '', clientId: g.clientId, clientSecret: g.clientSecret }
      : { userToken: g.userToken, clientId: g.clientId, clientSecret: g.clientSecret, pages: g.pages };
    await storeAccount(c, { provider: d.provider, accountId: chosen.id, accountName: chosen.name, currency: chosen.currency ?? '', credentials: encryptCredentials(credentials), expiresAt: g.expiresAt ? socialSqlDate(g.expiresAt) : null, connectedBy: a.id });
    await c.execute('DELETE FROM hostinger_social_oauth_states WHERE state_hash = ?', [pending.hash]);
    await c.execute('INSERT INTO audit_logs (id, actor_id, entity_type, entity_id, action, field_name, new_value) VALUES (UUID(), ?, ?, ?, ?, ?, ?)', [a.id, 'ads_account', `${d.provider}:${chosen.id}`.slice(0, 36), 'update', 'connected', chosen.id]);
    return { connected: true, accountName: chosen.name };
  });
}

/** Removes one ad account here, or every account of the platform when none is named. Campaigns already running at the
 * provider keep running there; the CRM can no longer pause them. Figures already read stay in the reports. */
export async function disconnectAdsAccount(pool, token, input, { fetch: f }) {
  const d = z.object({ provider, accountId: z.string().trim().min(1).max(100).optional() }).strict().parse(input);
  const a = await superAdmin(pool, token);
  const rows = await accountRows(pool, d.provider, d.accountId ?? null);
  const refreshTokens = new Set();
  for (const row of rows) { try { const token_ = decryptCredentials(row.encrypted_credentials).refreshToken; if (token_) refreshTokens.add(token_); } catch { /* Unreadable access is simply deleted. */ } }
  const left = await withTransaction(pool, async (c) => {
    await removeAccounts(c, d.provider, d.accountId ?? null);
    const remaining = await accountRows(c, d.provider);
    if (!remaining.length) await c.execute('DELETE FROM hostinger_social_oauth_states WHERE platform = ?', [stateName(d.provider)]);
    for (const row of rows) await c.execute('INSERT INTO audit_logs (id, actor_id, entity_type, entity_id, action, field_name, new_value) VALUES (UUID(), ?, ?, ?, ?, ?, ?)', [a.id, 'ads_account', `${d.provider}:${row.account_id}`.slice(0, 36), 'delete', 'disconnected', row.account_id]);
    return remaining;
  });
  // Google's access is withdrawn only when no remaining account uses the same sign-in. Meta's is left alone: the same
  // Facebook sign-in may still serve the Page and Instagram connection.
  let revoked = false;
  if (d.provider === 'google') {
    for (const row of left) { try { refreshTokens.delete(decryptCredentials(row.encrypted_credentials).refreshToken); } catch { /* Not comparable: keep going. */ } }
    for (const refreshToken of refreshTokens) { try { await f('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: refreshToken }), signal: AbortSignal.timeout(15000) }); revoked = true; } catch { /* The stored access is gone either way. */ } }
  }
  return { disconnected: true, revoked };
}

/** One connected ad account (the named one, or the platform's first) with what a request needs to sign itself, or null.
 * Google gets a fresh access token on every use; `developerToken` is read at the same time so a replaced one takes effect at once. */
export async function adsAccount(c, name, f, accountId = null) {
  const row = (await accountRows(c, name, accountId))[0];
  if (!row) return null;
  const credentials = decryptCredentials(row.encrypted_credentials);
  const account = { provider: name, accountId: row.account_id, accountName: row.account_name, currency: row.currency, pages: credentials.pages ?? [] };
  if (name === 'meta') return { ...account, token: credentials.userToken };
  const developer = await developerToken(c);
  if (!developer) refuse('ads-token-missing');
  try { return { ...account, auth: { accessToken: await googleAccessToken(f, credentials), developerToken: developer } }; } catch (error) { throw asAdsError(error); }
}

/** Records how the last contact with an ad platform went. An "auth" answer means Reconnect is needed. */
export async function noteAdsSync(c, name, category = null, accountId = null) {
  await updateAccounts(c, "last_sync_at = IF(? IS NULL, UTC_TIMESTAMP(6), last_sync_at), last_error = ?, needs_reconnect = IF(? IS NULL, 0, IF(? = 'auth', 1, needs_reconnect))", [category, category, category, category], name, accountId);
}

/** Renews the Meta ad sign-in about two weeks before it runs out, at most once a day (Google renews itself on every use). */
export async function renewAdsTokens(pool, { fetch: f, now = new Date() }) {
  try {
    if (!credentialsKeyReady()) return { ready: false };
    const at = socialSqlDate(now.toISOString());
    const due = (await accountRows(pool, 'meta')).filter((row) => !row.needs_reconnect && row.token_expires_at && before(row.token_expires_at, now.getTime() + RENEW_DAYS * 86400000) && (!row.renewed_at || before(row.renewed_at, now.getTime() - 86400000)));
    if (!due.length) return { ready: true, renewed: false };
    let renewed = false, reason;
    for (const row of due) {
      try {
        const credentials = decryptCredentials(row.encrypted_credentials);
        const { userToken, expiresAt } = await metaLongLivedToken(f, { clientId: credentials.clientId, clientSecret: credentials.clientSecret, token: credentials.userToken }, now);
        const pages = (await metaPages(f, userToken)).map((p) => ({ id: p.id, name: p.name, accessToken: p.accessToken }));
        await updateAccounts(pool, 'encrypted_credentials = ?, token_expires_at = ?, renewed_at = ?, last_error = NULL', [encryptCredentials({ ...credentials, userToken, pages }), expiresAt ? socialSqlDate(expiresAt) : null, at], 'meta', row.account_id);
        renewed = true;
      } catch (error) {
        reason = error instanceof PlatformError ? error.category : 'refused';
        await updateAccounts(pool, "renewed_at = ?, last_error = ?, needs_reconnect = IF(? = 'auth', 1, needs_reconnect)", [at, reason, reason], 'meta', row.account_id);
        console.error('hostinger ads renewal:', reason);
      }
    }
    return { ready: true, renewed, ...(reason && !renewed ? { reason } : {}) };
  } catch (error) {
    if (adsTableMissing(error)) return { ready: false, tablesMissing: true };
    throw error;
  }
}
