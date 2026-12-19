import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, beforeEach, describe, it, expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';
import { renewSocialTokens } from '../../deploy/hostinger/mysql/social-connect.mjs';
import { linkSocialHrms } from './social-hrms';

const socketPath = process.env.HOSTINGER_TEST_SOCKET;
type Reply = { status?: number; json?: unknown } | Error;

const googleGrant = (refresh = true): Reply[] => [
  { json: { access_token: 'g-access-1', expires_in: 3600, ...(refresh ? { refresh_token: 'g-refresh-1' } : {}) } },
  { json: { items: [{ id: 'UC-main', snippet: { title: 'Interior Home Expert', customUrl: '@ihe' } }, { id: 'UC-second', snippet: { title: 'Second channel' } }] } },
];
const metaGrant = (): Reply[] => [
  { json: { access_token: 'm-short' } },
  { json: { access_token: 'm-user-1', expires_in: 60 * 86400 } },
  { json: { data: [{ id: 'page-1', name: 'IHE Page', access_token: 'm-page-1', instagram_business_account: { id: 'ig-1', username: 'ihe.official' } }, { id: 'page-2', name: 'Showroom', access_token: 'm-page-2' }] } },
];

describe.skipIf(!socketPath)('Hostinger account connections (Google, Facebook / Instagram) on isolated MySQL', () => {
  let pool: mysql.Pool, handler: (r: Request) => Promise<Response>;
  const origin = 'https://crm.example.invalid';
  const admin = randomUUID(), otherAdmin = randomUUID(), head = randomUUID(), manager = randomUUID();
  const social = randomUUID();
  const tokens = new Map<string, string>();
  const keyBefore = process.env.SOCIAL_CREDENTIALS_KEY;
  let replies: Reply[] = [];
  let requests: { url: string; method: string; body: string }[] = [];
  const platformFetch = async (url: string | URL, init: RequestInit = {}) => {
    requests.push({ url: String(url), method: init.method ?? 'GET', body: init.body instanceof URLSearchParams ? init.body.toString() : '' });
    const next = replies.shift();
    if (!next) throw new Error('unexpected request');
    if (next instanceof Error) throw next;
    return new Response(JSON.stringify(next.json ?? {}), { status: next.status ?? 200 });
  };
  const cookie = (id: string) => `__Host-crm_session=${tokens.get(id)}`;
  async function call(id: string, action: string, data?: unknown) {
    const res = await handler(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin, cookie: cookie(id) }, body: JSON.stringify(data === undefined ? { action } : { action, data }) }));
    return { status: res.status, body: await res.json() };
  }
  /** The provider sending the browser back: returns where this server redirects it. */
  async function comeBack(provider: string, query: Record<string, string>, id: string | null = admin) {
    const res = await handler(new Request(`${origin}/api/public/hostinger-social-oauth/${provider}?${new URLSearchParams(query)}`, { headers: id ? { cookie: cookie(id) } : {} }));
    expect(res.status).toBe(302);
    const location = res.headers.get('location') ?? '';
    expect(location.startsWith(`${origin}/social-media?`)).toBe(true);
    return new URL(location).searchParams;
  }
  async function start(platform: string, id = admin) {
    const reply = await call(id, 'social-connect-start', { platform });
    expect(reply.status).toBe(200);
    const url = new URL(reply.body.url);
    return { url, state: url.searchParams.get('state') ?? '' };
  }
  const account = async (platform: string) => (await call(admin, 'social-accounts')).body.accounts.find((a: { platform: string }) => a.platform === platform);
  const stored = async (platform: string) => { const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT encrypted_credentials FROM hostinger_social_accounts WHERE platform = ?', [platform]); return String(rows[0]?.encrypted_credentials ?? ''); };
  beforeAll(async () => {
    process.env.SOCIAL_CREDENTIALS_KEY = 'cd'.repeat(32);
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('DROP DATABASE IF EXISTS social_connect_test'); await pool.query('CREATE DATABASE social_connect_test'); await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'social_connect_test', multipleStatements: true, timezone: 'Z', dateStrings: true });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/social-schema.sql', 'mysql/social-publish-schema.sql', 'mysql/social-workflow-schema.sql', 'mysql/social-media-schema.sql', 'mysql/social-connect-schema.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    await pool.execute("INSERT INTO departments (id,name,head_id) VALUES (?,'Social Media',?)", [social, head]);
    const people: [string, string, string | null, string | null, string][] = [
      [admin, 'super_admin', null, null, 'Director'], [otherAdmin, 'super_admin', null, null, 'Co-Director'],
      [head, 'team_head', social, null, 'Social Media Head'], [manager, 'team_member', social, head, 'Social Media Manager'],
    ];
    for (const [id, role, dept, mgr, designation] of people) {
      await pool.execute('INSERT INTO profiles (id,email,full_name,phone,is_active,joined_on,department_id,manager_id,designation) VALUES (?,?,?,?,1,?,?,?,?)', [id, `${id}@example.invalid`, designation, '+919800000001', '2026-01-01', dept, mgr, designation]);
      await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)', [randomUUID(), id, role]);
      await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?,?,UTC_TIMESTAMP(6))', [id, `${id}@example.invalid`]);
      const s = createSession(); tokens.set(id, s.token); await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)', [s.tokenHash, id, s.expiresAt]);
    }
    await linkSocialHrms(pool, social);
    handler = createAccountHandler({ pool, origin, consumeRateLimit: async () => true, socialFetch: platformFetch });
  });
  afterAll(async () => {
    if (keyBefore === undefined) delete process.env.SOCIAL_CREDENTIALS_KEY; else process.env.SOCIAL_CREDENTIALS_KEY = keyBefore;
    if (pool) { await pool.query('DROP DATABASE social_connect_test'); await pool.end(); }
  });
  beforeEach(() => { replies = []; requests = []; });

  it('lets only the Super Admin see or change connections, and needs the app settings before Connect', async () => {
    for (const id of [head, manager]) {
      expect((await call(id, 'social-apps')).status).toBe(403);
      expect((await call(id, 'social-save-app', { provider: 'google', clientId: 'client-x', clientSecret: 'secret-x' })).status).toBe(403);
      expect((await call(id, 'social-connect-start', { platform: 'youtube' })).status).toBe(403);
      expect((await call(id, 'social-connect-options', { platform: 'youtube' })).status).toBe(403);
      expect((await call(id, 'social-connect-choose', { platform: 'youtube', accountId: 'UC-main' })).status).toBe(403);
      expect((await call(id, 'social-disconnect', { platform: 'youtube' })).status).toBe(403);
    }
    expect((await call(admin, 'social-connect-start', { platform: 'youtube' })).status).toBe(409);
    expect((await call(admin, 'social-save-app', { provider: 'google', clientId: 'google-client-id', clientSecret: 'google-client-secret' })).status).toBe(200);
    expect((await call(admin, 'social-save-app', { provider: 'meta', clientId: 'meta-app-id', clientSecret: 'meta-app-secret' })).status).toBe(200);
    const apps = (await call(admin, 'social-apps')).body;
    expect(apps.encryptionReady).toBe(true);
    expect(apps.apps).toEqual([
      expect.objectContaining({ provider: 'google', clientId: 'google-client-id', redirectUri: `${origin}/api/public/hostinger-social-oauth/google` }),
      expect.objectContaining({ provider: 'meta', clientId: 'meta-app-id', redirectUri: `${origin}/api/public/hostinger-social-oauth/meta` }),
    ]);
    expect(JSON.stringify(apps)).not.toContain('secret');
    const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT encrypted_secret FROM hostinger_social_apps');
    expect(rows.map((r) => String(r.encrypted_secret)).join(' ')).not.toMatch(/google-client-secret|meta-app-secret/);
  });

  it('connects a YouTube channel: sign-in address, one-time return, channel choice, sealed tokens', async () => {
    const { url, state } = await start('youtube');
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe('google-client-id');
    expect(url.searchParams.get('redirect_uri')).toBe(`${origin}/api/public/hostinger-social-oauth/google`);
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);

    // Nobody signed in, another Super Admin's browser, an unknown value and the wrong provider are all turned away without calling Google.
    expect((await comeBack('google', { state, code: 'code-1' }, null)).get('result')).toBe('signed-out');
    expect((await comeBack('google', { state, code: 'code-1' }, otherAdmin)).get('result')).toBe('expired');
    expect((await comeBack('google', { state: 'x'.repeat(43), code: 'code-1' })).get('result')).toBe('expired');
    expect((await comeBack('meta', { state, code: 'code-1' })).get('result')).toBe('expired');
    expect(requests).toHaveLength(0);

    replies = googleGrant();
    const back = await comeBack('google', { state, code: 'code-1' });
    expect(Object.fromEntries(back)).toEqual({ tab: 'settings', connect: 'youtube', result: 'choose' });
    expect(requests[0]?.body).toContain('code=code-1');
    // The one-time value cannot be used twice.
    expect((await comeBack('google', { state, code: 'code-1' })).get('result')).toBe('expired');
    expect(requests).toHaveLength(2);

    const options = (await call(admin, 'social-connect-options', { platform: 'youtube' })).body.options;
    expect(options).toEqual([{ id: 'UC-main', name: 'Interior Home Expert', detail: '@ihe' }, { id: 'UC-second', name: 'Second channel', detail: '' }]);
    expect((await call(otherAdmin, 'social-connect-options', { platform: 'youtube' })).body.options).toEqual([]);
    expect((await call(admin, 'social-connect-choose', { platform: 'youtube', accountId: 'UC-someone-else' })).status).toBe(409);
    expect((await call(otherAdmin, 'social-connect-choose', { platform: 'youtube', accountId: 'UC-main' })).status).toBe(409);
    expect((await call(admin, 'social-connect-choose', { platform: 'youtube', accountId: 'UC-main' })).body).toEqual({ connected: true, accountName: 'Interior Home Expert' });
    expect((await call(admin, 'social-connect-choose', { platform: 'youtube', accountId: 'UC-main' })).status).toBe(409);

    const listed = await account('youtube');
    expect(listed).toMatchObject({ accountId: 'UC-main', accountName: 'Interior Home Expert', method: 'oauth', needsReconnect: false, lastError: null, lastSyncAt: null });
    expect(JSON.stringify((await call(admin, 'social-accounts')).body)).not.toMatch(/g-access-1|g-refresh-1|google-client-secret/);
    expect(await stored('youtube')).not.toMatch(/g-access-1|g-refresh-1|google-client-secret/);
    const [left] = await pool.query<mysql.RowDataPacket[]>('SELECT COUNT(*) n FROM hostinger_social_oauth_states');
    expect(Number(left[0]?.n)).toBe(0);
  });

  it('tests the connection with a renewed Google token and marks Reconnect when Google rejects it', async () => {
    replies = [{ json: { access_token: 'g-access-2' } }, { json: { items: [{ id: 'UC-main', snippet: { title: 'Interior Home Expert' } }] } }];
    expect((await call(admin, 'social-test-account', { platform: 'youtube' })).body).toEqual({ ok: true, name: 'Interior Home Expert' });
    expect(requests[0]?.body).toContain('refresh_token=g-refresh-1');
    expect((await account('youtube')).lastSyncAt).toBeTruthy();
    replies = [{ status: 400, json: { error: 'invalid_grant' } }];
    expect((await call(admin, 'social-test-account', { platform: 'youtube' })).body).toEqual({ ok: false, reason: 'auth' });
    expect(await account('youtube')).toMatchObject({ needsReconnect: true, lastError: 'auth' });
  });

  it('reports a refused, cancelled or incomplete sign-in with a short word and keeps nothing', async () => {
    let attempt = await start('youtube');
    expect((await comeBack('google', { state: attempt.state, error: 'access_denied' })).get('result')).toBe('denied');
    attempt = await start('youtube');
    replies = googleGrant(false);
    expect((await comeBack('google', { state: attempt.state, code: 'code-2' })).get('result')).toBe('no-refresh');
    attempt = await start('youtube');
    replies = [{ json: { access_token: 'g-access-3', refresh_token: 'g-refresh-3' } }, { json: { items: [] } }];
    expect((await comeBack('google', { state: attempt.state, code: 'code-3' })).get('result')).toBe('no-accounts');
    attempt = await start('youtube');
    replies = [{ status: 400, json: { error: 'invalid_grant', error_description: 'provider text that must not leak' } }];
    const failed = await comeBack('google', { state: attempt.state, code: 'code-4' });
    expect(failed.get('result')).toBe('failed');
    expect(failed.toString()).not.toContain('provider');
    expect((await call(admin, 'social-connect-options', { platform: 'youtube' })).body.options).toEqual([]);
    // The channel connected earlier is untouched by failed attempts.
    expect((await account('youtube')).accountId).toBe('UC-main');
  });

  it('connects a Facebook Page and the Instagram account linked to a Page from one Meta app', async () => {
    let attempt = await start('facebook');
    expect(attempt.url.origin + attempt.url.pathname).toBe('https://www.facebook.com/v21.0/dialog/oauth');
    expect(attempt.url.searchParams.get('scope')).toContain('pages_manage_posts');
    replies = metaGrant();
    expect((await comeBack('meta', { state: attempt.state, code: 'meta-code-1' })).get('result')).toBe('choose');
    expect((await call(admin, 'social-connect-options', { platform: 'facebook' })).body.options).toEqual([
      { id: 'page-1', name: 'IHE Page', detail: 'Instagram: @ihe.official' }, { id: 'page-2', name: 'Showroom', detail: '' },
    ]);
    expect((await call(admin, 'social-connect-choose', { platform: 'facebook', accountId: 'page-2' })).status).toBe(200);
    const facebook = await account('facebook');
    expect(facebook).toMatchObject({ accountId: 'page-2', accountName: 'Showroom', method: 'oauth' });
    expect(new Date(facebook.tokenExpiresAt).getTime()).toBeGreaterThan(Date.now() + 50 * 86400000);

    attempt = await start('instagram');
    expect(attempt.url.searchParams.get('scope')).toContain('instagram_content_publish');
    replies = metaGrant();
    expect((await comeBack('meta', { state: attempt.state, code: 'meta-code-2' })).get('result')).toBe('choose');
    // Only Pages with a linked professional Instagram account are offered.
    expect((await call(admin, 'social-connect-options', { platform: 'instagram' })).body.options).toEqual([{ id: 'ig-1', name: '@ihe.official', detail: 'Facebook Page: IHE Page' }]);
    expect((await call(admin, 'social-connect-choose', { platform: 'instagram', accountId: 'ig-1' })).status).toBe(200);
    expect(await account('instagram')).toMatchObject({ accountId: 'ig-1', accountName: '@ihe.official', method: 'oauth' });
    expect(`${await stored('facebook')} ${await stored('instagram')}`).not.toMatch(/m-user-1|m-page-1|m-page-2|meta-app-secret/);

    replies = [{ json: { name: 'Showroom' } }];
    expect((await call(admin, 'social-test-account', { platform: 'facebook' })).body).toEqual({ ok: true, name: 'Showroom' });
    expect(requests.at(-1)?.url).toContain('access_token=m-page-2');
  });

  it('renews Meta sign-ins shortly before they run out, once a day, and asks for Reconnect when Meta rejects them', async () => {
    // Nothing is due while the sign-in still has more than 15 days.
    expect(await renewSocialTokens(pool, { fetch: platformFetch, now: new Date() })).toEqual({ ready: true, results: [] });
    expect(requests).toHaveLength(0);
    const later = new Date(Date.now() + 50 * 86400000);
    replies = [{ json: { access_token: 'm-user-2', expires_in: 60 * 86400 } }, { json: { access_token: 'm-page-2b' } }, { status: 400, json: { error: { code: 190 } } }];
    const result = await renewSocialTokens(pool, { fetch: platformFetch, now: later });
    expect(result.results.toSorted((a: { platform: string }, b: { platform: string }) => a.platform.localeCompare(b.platform))).toEqual([{ platform: 'facebook', ok: true }, { platform: 'instagram', ok: false, reason: 'auth' }]);
    expect(requests[0]?.url).toContain('fb_exchange_token=m-user-1');
    const facebook = await account('facebook');
    expect(new Date(facebook.tokenExpiresAt).getTime()).toBeGreaterThan(later.getTime() + 50 * 86400000);
    expect(facebook.needsReconnect).toBe(false);
    expect(await account('instagram')).toMatchObject({ needsReconnect: true, lastError: 'auth' });
    // The renewed Page token is the one used from now on.
    replies = [{ json: { name: 'Showroom' } }];
    await call(admin, 'social-test-account', { platform: 'facebook' });
    expect(requests.at(-1)?.url).toContain('access_token=m-page-2b');
    // Neither is tried again the same day: one was renewed, the other waits for a person.
    requests = [];
    expect(await renewSocialTokens(pool, { fetch: platformFetch, now: new Date(later.getTime() + 3600000) })).toEqual({ ready: true, results: [] });
    expect(requests).toHaveLength(0);
  });

  it('disconnects: removes the stored tokens and withdraws access only when no other platform shares the sign-in', async () => {
    replies = [];
    expect((await call(admin, 'social-disconnect', { platform: 'facebook' })).body).toEqual({ disconnected: true, revoked: false });
    expect(requests).toHaveLength(0);
    expect(await account('facebook')).toBeUndefined();
    expect(await stored('facebook')).toBe('');
    replies = [{ json: { success: true } }];
    expect((await call(admin, 'social-disconnect', { platform: 'instagram' })).body).toEqual({ disconnected: true, revoked: true });
    expect(requests[0]).toMatchObject({ method: 'DELETE' });
    expect(requests[0]?.url).toContain('/me/permissions');
    replies = [{ json: {} }];
    expect((await call(admin, 'social-disconnect', { platform: 'youtube' })).body).toEqual({ disconnected: true, revoked: true });
    expect(requests[1]?.url).toBe('https://oauth2.googleapis.com/revoke');
    expect((await call(admin, 'social-accounts')).body.accounts).toEqual([]);
    const [audit] = await pool.query<mysql.RowDataPacket[]>("SELECT field_name FROM audit_logs WHERE entity_type = 'social_account' ORDER BY field_name");
    expect(audit.map((r) => r.field_name)).toEqual(expect.arrayContaining(['connected', 'disconnected']));
  });

  it('keeps the manual API settings form working, shown as typed in by hand', async () => {
    const attempt = await start('youtube');
    replies = googleGrant();
    await comeBack('google', { state: attempt.state, code: 'code-9' });
    await call(admin, 'social-connect-choose', { platform: 'youtube', accountId: 'UC-second' });
    expect((await account('youtube')).method).toBe('oauth');
    expect((await call(admin, 'social-save-account', { platform: 'youtube', accountId: 'UC-typed', accessToken: 'typed-token' })).status).toBe(200);
    expect(await account('youtube')).toMatchObject({ accountId: 'UC-typed', method: 'manual', accountName: null, needsReconnect: false });
  });
});
