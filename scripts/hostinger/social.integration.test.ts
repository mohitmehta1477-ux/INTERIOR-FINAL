import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';
import { linkSocialHrms } from './social-hrms';

const socketPath = process.env.HOSTINGER_TEST_SOCKET;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from('creative')]).toString('base64');
const hours = (n: number) => new Date(Date.now() + n * 3600000).toISOString();

describe.skipIf(!socketPath)('Hostinger social work: assignment, review, files, reports and API settings on isolated MySQL', () => {
  let pool: mysql.Pool, handler: (r: Request) => Promise<Response>;
  const origin = 'https://crm.example.invalid';
  const admin = randomUUID(), head = randomUUID(), manager = randomUUID(), editor = randomUUID(), designer = randomUUID(), outsider = randomUUID();
  const social = randomUUID(), design = randomUUID();
  const tokens = new Map<string, string>();
  async function call(id: string, action: string, data?: unknown, headers: Record<string, string> = {}) {
    const cookie = `__Host-crm_session=${tokens.get(id)}`;
    const res = await handler(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin, cookie, ...headers }, body: JSON.stringify(data === undefined ? { action } : { action, data }) }));
    return { status: res.status, body: await res.json() };
  }
  const change = (id: string, data: unknown) => call(id, 'social-change', data, { 'x-crm-upload': 'social' });
  const brief = (over: Record<string, unknown> = {}) => ({ title: 'Diwali reel', category: 'social_media', priority: 'high', assigneeId: editor, instructions: 'Thirty second reel', startAt: hours(-1), deadline: hours(48), target: 2, ...over });
  async function statusOf(id: string) {
    const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT status FROM hostinger_social_tasks WHERE id = ?', [id]);
    return rows[0]?.status;
  }

  beforeAll(async () => {
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('CREATE DATABASE social_test'); await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'social_test', multipleStatements: true, timezone: 'Z', dateStrings: true });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/social-schema.sql', 'mysql/social-workflow-schema.sql', 'mysql/social-media-schema.sql', 'mysql/social-post-text-schema.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    await pool.execute("INSERT INTO departments (id,name,head_id) VALUES (?,'Social Media',?),(?,'Design',NULL)", [social, head, design]);
    const people: [string, string, string | null, string | null, string][] = [
      [admin, 'super_admin', null, null, 'Director'], [head, 'team_head', social, null, 'Social Media Head'], [manager, 'team_member', social, head, 'Social Media Manager'],
      [editor, 'team_member', social, manager, 'Video Editor'], [designer, 'team_member', social, manager, 'Graphic Designer'], [outsider, 'team_member', design, null, 'Draftsman'],
    ];
    for (const [id, role, dept, mgr, designation] of people) {
      await pool.execute('INSERT INTO profiles (id,email,full_name,phone,is_active,joined_on,department_id,manager_id,designation) VALUES (?,?,?,?,1,?,?,?,?)', [id, `${id}@example.invalid`, designation, '+919800000001', '2026-01-01', dept, mgr, designation]);
      await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)', [randomUUID(), id, role]);
      await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?,?,UTC_TIMESTAMP(6))', [id, `${id}@example.invalid`]);
      const s = createSession(); tokens.set(id, s.token); await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)', [s.tokenHash, id, s.expiresAt]);
    }
    await linkSocialHrms(pool, social);
    handler = createAccountHandler({ pool, origin, consumeRateLimit: async () => true });
  });
  afterAll(async () => { if (pool) { await pool.query('DROP DATABASE social_test'); await pool.end(); } });

  it('opens the desk only for the social team and Super Admin, with the right workspace for each', async () => {
    expect((await call(outsider, 'social-board')).status).toBe(403);
    expect((await call(editor, 'social-board')).body).toMatchObject({ canManage: false, isHead: false, isSuperAdmin: false });
    expect((await call(manager, 'social-board')).body).toMatchObject({ canManage: true, isHead: false });
    expect((await call(head, 'social-board')).body).toMatchObject({ canManage: true, isHead: true });
    const board = (await call(admin, 'social-board')).body;
    expect(board.isSuperAdmin).toBe(true);
    expect(board.people.map((p: { id: string }) => p.id).toSorted()).toEqual([head, manager, editor, designer].toSorted());
  });

  it('lets only a manager or head assign work, only inside the team, with a deadline after the start', async () => {
    expect((await call(editor, 'social-create', brief())).status).toBe(403);
    expect((await call(manager, 'social-create', brief({ assigneeId: outsider }))).status).toBe(403);
    expect((await call(manager, 'social-create', brief({ deadline: hours(-2) }))).status).toBe(400);
    const created = await call(manager, 'social-create', brief());
    expect(created.status).toBe(201);
    const [n] = await pool.query<mysql.RowDataPacket[]>('SELECT title FROM notifications WHERE user_id = ?', [editor]);
    expect(n.map((r) => r.title)).toContain('New social work assigned');
    expect((await call(designer, 'social-detail', { id: created.body.id })).status).toBe(403);
    expect((await call(designer, 'social-board')).body.tasks).toHaveLength(0);
    expect((await call(editor, 'social-board')).body.tasks).toHaveLength(1);
  });

  it('runs brief → submit → revision → head approval → published link → completed, refusing each out-of-turn step', async () => {
    const id = (await call(manager, 'social-create', brief({ title: 'Launch reel' }))).body.id;
    expect((await change(manager, { id, action: 'start' })).status).toBe(409);
    expect((await call(editor, 'social-change', { id, action: 'start' })).status).toBe(400);
    expect((await change(editor, { id, action: 'start' })).status).toBe(200);
    expect((await change(editor, { id, action: 'submit', delivered: 2 })).status).toBe(400);
    expect((await change(editor, { id, action: 'submit', delivered: 2, file: { name: 'reel.png', mime: 'image/png', data: Buffer.from('not an image').toString('base64') } })).status).toBe(400);
    expect(await statusOf(id)).toBe('in_progress');
    expect((await change(editor, { id, action: 'submit', delivered: 1, note: 'First cut', file: { name: 'reel.png', mime: 'image/png', data: png } })).status).toBe(200);
    expect((await change(editor, { id, action: 'approve', quality: 5 })).status).toBe(409);
    expect((await change(manager, { id, action: 'review' })).status).toBe(200);
    expect((await change(manager, { id, action: 'approve' })).status).toBe(400);
    expect((await change(manager, { id, action: 'revise' })).status).toBe(400);
    expect((await change(manager, { id, action: 'revise', note: 'Shorten the intro' })).status).toBe(200);
    expect(await statusOf(id)).toBe('revision_required');
    expect((await change(editor, { id, action: 'start' })).status).toBe(200);
    expect((await change(editor, { id, action: 'submit', delivered: 2, file: { name: 'reel-v2.png', mime: 'image/png', data: png } })).status).toBe(200);
    expect((await change(manager, { id, action: 'review' })).status).toBe(200);
    expect((await change(manager, { id, action: 'forward' })).status).toBe(200);
    expect((await change(manager, { id, action: 'approve', quality: 4 })).status).toBe(409);
    expect((await change(head, { id, action: 'approve', quality: 4 })).status).toBe(200);
    expect((await change(manager, { id, action: 'complete' })).status).toBe(409);
    // Scheduling is never a reminder: the old reminder step is refused, a scheduled post is a queued post.
    expect((await change(manager, { id, action: 'schedule', platform: 'instagram', scheduledAt: hours(5) })).status).toBe(400);
    expect((await change(manager, { id, action: 'publish', platform: 'instagram', url: 'http://instagram.com/p/x' })).status).toBe(400);
    expect(await statusOf(id)).toBe('approved');
    expect((await change(manager, { id, action: 'publish', platform: 'instagram', url: 'https://www.instagram.com/p/abc/' })).status).toBe(200);
    expect((await change(manager, { id, action: 'complete' })).status).toBe(200);
    expect(await statusOf(id)).toBe('completed');

    const detail = (await call(editor, 'social-detail', { id })).body;
    expect(detail.events.map((e: { action: string }) => e.action)).toEqual(['assigned', 'start', 'submit', 'review', 'revise', 'start', 'submit', 'review', 'forward', 'approve', 'publish', 'complete']);
    expect(detail.files.map((f: { name: string }) => f.name)).toEqual(['reel.png', 'reel-v2.png']);
    expect(detail.publications).toHaveLength(1);
    expect(detail.publications[0]).toMatchObject({ platform: 'instagram', status: 'published', url: 'https://www.instagram.com/p/abc/' });
    expect((await call(designer, 'social-file', { id: detail.files[0].id })).status).toBe(403);
    const file = (await call(editor, 'social-file', { id: detail.files[0].id })).body.file;
    expect(file).toEqual({ name: 'reel.png', mime: 'image/png', data: png });
    const [h] = await pool.query<mysql.RowDataPacket[]>('SELECT title FROM notifications WHERE user_id = ?', [head]);
    expect(h.map((r) => r.title)).toContain('Social content awaiting review');
  });

  it('completes marketing work straight after approval, as an internal delivery', async () => {
    const id = (await call(head, 'social-create', brief({ title: 'Brochure', category: 'marketing', assigneeId: designer, target: 1 }))).body.id;
    await change(designer, { id, action: 'start' });
    await change(designer, { id, action: 'submit', delivered: 1, file: { name: 'brochure.png', mime: 'image/png', data: png } });
    await change(head, { id, action: 'review' });
    expect((await change(head, { id, action: 'approve', quality: 5 })).status).toBe(200);
    expect((await change(head, { id, action: 'complete' })).status).toBe(200);
  });

  it('scores the team by the agreed weights: completion 30, on time 25, quality 25, first approval 10, target 10', async () => {
    const board = (await call(head, 'social-board')).body;
    // Three tasks: one still assigned, the reel (quality 4, one revision, 2 of 2 units), the brochure (quality 5, first try, 1 of 1).
    expect(board.tasks).toHaveLength(3);
    expect(board.performance).toEqual({ completion: 20, onTime: 16.67, quality: 22.5, firstApproval: 5, target: 6, total: 70.17 });
    const designerScore = board.employeePerformance.find((p: { id: string }) => p.id === designer);
    expect(designerScore).toMatchObject({ completion: 30, onTime: 25, quality: 25, firstApproval: 10, target: 10, total: 100 });
  });

  it('keeps API settings for Super Admin only, refuses to save without the encryption key and never returns a secret', async () => {
    const settings = { platform: 'instagram', accountId: '17841400000000000', accessToken: 'synthetic-access-token', clientSecret: 'synthetic-client-secret' };
    expect((await call(manager, 'social-accounts')).status).toBe(403);
    expect((await call(head, 'social-save-account', settings)).status).toBe(403);
    const before = process.env.SOCIAL_CREDENTIALS_KEY;
    delete process.env.SOCIAL_CREDENTIALS_KEY;
    try {
      expect((await call(admin, 'social-accounts')).body.encryptionReady).toBe(false);
      expect((await call(admin, 'social-save-account', settings)).status).toBe(503);
      process.env.SOCIAL_CREDENTIALS_KEY = 'ab'.repeat(32);
      expect((await call(admin, 'social-save-account', settings)).status).toBe(200);
      const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT encrypted_credentials FROM hostinger_social_accounts WHERE platform = ?', ['instagram']);
      expect(String(rows[0]?.encrypted_credentials)).not.toContain('synthetic');
      const listed = (await call(admin, 'social-accounts')).body;
      expect(listed.encryptionReady).toBe(true);
      expect(JSON.stringify(listed)).not.toContain('synthetic');
      expect(listed.accounts).toHaveLength(1);
      expect(listed.accounts[0]).toMatchObject({ platform: 'instagram', accountId: '17841400000000000', configured: true });
    } finally {
      if (before === undefined) delete process.env.SOCIAL_CREDENTIALS_KEY; else process.env.SOCIAL_CREDENTIALS_KEY = before;
    }
  });

  it('records posts made outside the CRM for several platforms in one step, each with its own link, and lets only the manager delete a wrong entry', async () => {
    const id = (await call(manager, 'social-create', brief({ title: 'Festive post', assigneeId: designer, target: 1 }))).body.id;
    await change(designer, { id, action: 'start' });
    await change(designer, { id, action: 'submit', delivered: 1, file: { name: 'post.png', mime: 'image/png', data: png } });
    await change(manager, { id, action: 'review' });
    await change(manager, { id, action: 'approve', quality: 4 });
    const text = { postTitle: 'Festive kitchens', caption: 'Book your festive makeover', keywords: 'interiordesign, kitchen' };
    expect((await change(manager, { id, action: 'publish', platforms: [] })).status).toBe(400);
    // Every ticked platform needs its own HTTPS link.
    expect((await change(manager, { id, action: 'publish', platforms: ['instagram', 'youtube'], urls: { instagram: 'https://www.instagram.com/p/f1/' } })).status).toBe(400);
    expect(await statusOf(id)).toBe('approved');
    expect((await change(manager, { id, action: 'publish', platforms: ['instagram', 'youtube'], urls: { instagram: 'https://www.instagram.com/p/f1/', youtube: 'https://youtu.be/f1' }, ...text })).status).toBe(200);
    expect(await statusOf(id)).toBe('published');
    const posts = (await call(designer, 'social-detail', { id })).body.publications;
    expect(posts.map((p: { platform: string }) => p.platform).toSorted()).toEqual(['instagram', 'youtube']);
    expect(posts.find((p: { platform: string }) => p.platform === 'youtube')).toMatchObject({ status: 'published', url: 'https://youtu.be/f1', title: 'Festive kitchens', caption: 'Book your festive makeover', keywords: 'interiordesign, kitchen' });
    // A wrong entry: the employee may not delete it, the manager may, and the task falls back to what is left.
    expect((await call(designer, 'social-delete-publication', { id, platform: 'youtube' })).status).toBe(403);
    expect((await call(manager, 'social-delete-publication', { id, platform: 'youtube' })).status).toBe(200);
    expect((await call(manager, 'social-delete-publication', { id, platform: 'youtube' })).status).toBe(404);
    expect(await statusOf(id)).toBe('published');
    expect((await call(manager, 'social-delete-publication', { id, platform: 'instagram' })).status).toBe(200);
    expect(await statusOf(id)).toBe('approved');
    expect((await call(manager, 'social-detail', { id })).body.publications).toHaveLength(0);
    const [left] = await pool.query<mysql.RowDataPacket[]>('SELECT platform FROM hostinger_social_publication_text WHERE task_id = ?', [id]);
    expect(left).toHaveLength(0);
  });
});
