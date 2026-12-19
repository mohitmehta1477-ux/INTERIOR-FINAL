import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, beforeEach, describe, it, expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';
import { linkSocialHrms } from './social-hrms';
import { drainSocialPublishing } from '../../deploy/hostinger/mysql/social-publishing.mjs';

const socketPath = process.env.HOSTINGER_TEST_SOCKET;
const jpg = Buffer.concat([Buffer.from([255, 216, 255, 224]), Buffer.from('approved-creative')]);
const hours = (n: number) => new Date(Date.now() + n * 3600000).toISOString();
type Reply = { status?: number; json?: unknown } | Error;

const box = (type: string, ...parts: Buffer[]) => { const body = Buffer.concat(parts); const head = Buffer.alloc(8); head.writeUInt32BE(body.length + 8, 0); head.write(type, 4, 'latin1'); return Buffer.concat([head, body]); };
/** A minimal MP4 whose header states a length and a picture size, as a phone or an editor writes it. */
function mp4(seconds: number, width: number, height: number) {
  const mvhd = Buffer.alloc(100); mvhd.writeUInt32BE(1000, 12); mvhd.writeUInt32BE(seconds * 1000, 16);
  const tkhd = Buffer.alloc(84); tkhd.writeInt32BE(0x10000, 40); tkhd.writeInt32BE(0x10000, 56); tkhd.writeUInt32BE(width * 65536, 76); tkhd.writeUInt32BE(height * 65536, 80);
  return Buffer.concat([box('ftyp', Buffer.from('isom0000isom')), box('moov', box('mvhd', mvhd), box('trak', box('tkhd', tkhd))), box('mdat', Buffer.from('frames'))]);
}

describe.skipIf(!socketPath)('Hostinger automatic social posting on isolated MySQL', () => {
  let pool: mysql.Pool, handler: (r: Request) => Promise<Response>;
  const origin = 'https://crm.example.invalid';
  const admin = randomUUID(), head = randomUUID(), manager = randomUUID(), editor = randomUUID(), designer = randomUUID();
  const social = randomUUID();
  const tokens = new Map<string, string>();
  const keyBefore = process.env.SOCIAL_CREDENTIALS_KEY;
  /** The platforms: each test lists the replies it expects, and every request made is kept. */
  let replies: (Reply | ((url: string) => Promise<Reply>))[] = [];
  let requests: { url: string; body: unknown }[] = [];
  const platformFetch = async (url: string | URL, init: RequestInit = {}) => {
    requests.push({ url: String(url), body: init.body });
    const next = replies.shift();
    if (!next) throw new Error('unexpected request');
    const reply = typeof next === 'function' ? await next(String(url)) : next;
    if (reply instanceof Error) throw reply;
    return new Response(JSON.stringify(reply.json ?? {}), { status: reply.status ?? 200 });
  };
  const drain = () => drainSocialPublishing(pool, { fetch: platformFetch, origin, pollMs: 1 });

  async function call(id: string, action: string, data?: unknown, headers: Record<string, string> = {}) {
    const cookie = `__Host-crm_session=${tokens.get(id)}`;
    const res = await handler(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin, cookie, ...headers }, body: JSON.stringify(data === undefined ? { action } : { action, data }) }));
    return { status: res.status, body: await res.json() };
  }
  const change = (id: string, data: unknown) => call(id, 'social-change', data, { 'x-crm-upload': 'social' });
  /** A social task approved by the manager, with one JPG submitted by the editor. */
  async function approvedTask(title: string) {
    const id: string = (await call(manager, 'social-create', { title, category: 'social_media', priority: 'high', assigneeId: editor, instructions: 'Post for the page', startAt: hours(-1), deadline: hours(48), target: 1 })).body.id;
    await change(editor, { id, action: 'start' });
    await change(editor, { id, action: 'submit', delivered: 1, file: { name: 'post.jpg', mime: 'image/jpeg', data: jpg.toString('base64') } });
    await change(manager, { id, action: 'review' });
    expect((await change(manager, { id, action: 'approve', quality: 5 })).status).toBe(200);
    const fileId: string = (await call(manager, 'social-detail', { id })).body.files[0].id;
    return { id, fileId };
  }
  async function job(taskId: string, platform: string) {
    const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT status,attempts,failure,url,run_at FROM hostinger_social_publish_jobs WHERE task_id = ? AND platform = ?', [taskId, platform]);
    return rows[0];
  }
  async function taskStatus(id: string) {
    const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT status FROM hostinger_social_tasks WHERE id = ?', [id]);
    return rows[0]?.status;
  }

  beforeAll(async () => {
    process.env.SOCIAL_CREDENTIALS_KEY = 'ab'.repeat(32);
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('CREATE DATABASE social_publish_test'); await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'social_publish_test', multipleStatements: true, timezone: 'Z', dateStrings: true });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/social-schema.sql', 'mysql/social-publish-schema.sql', 'mysql/social-publish-log-schema.sql', 'mysql/social-workflow-schema.sql', 'mysql/social-media-schema.sql','mysql/growth.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    await pool.execute("INSERT INTO departments (id,name,head_id) VALUES (?,'Social Media',?)", [social, head]);
    const people: [string, string, string | null, string | null, string][] = [
      [admin, 'super_admin', null, null, 'Director'], [head, 'team_head', social, null, 'Social Media Head'], [manager, 'team_member', social, head, 'Social Media Manager'],
      [editor, 'team_member', social, manager, 'Video Editor'], [designer, 'team_member', social, manager, 'Graphic Designer'],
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
    if (pool) { await pool.query('DROP DATABASE social_publish_test'); await pool.end(); }
  });
  beforeEach(() => { replies = []; requests = []; });

  it('stays off until Super Admin switches it on, and needs saved API settings for the platform', async () => {
    const { id, fileId } = await approvedTask('Switch check');
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId })).status).toBe(409);
    expect((await call(manager, 'social-set-publishing', { enabled: true })).status).toBe(403);
    expect((await call(admin, 'social-accounts')).body.publishingEnabled).toBe(false);
    expect((await call(admin, 'social-set-publishing', { enabled: true })).status).toBe(200);
    expect((await call(admin, 'social-accounts')).body.publishingEnabled).toBe(true);
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId })).status).toBe(409);
    for (const platform of ['facebook', 'instagram', 'youtube']) expect((await call(admin, 'social-save-account', { platform, accountId: '1234', accessToken: 'synthetic-token' })).status).toBe(200);
    expect((await call(editor, 'social-queue-publish', { id, platform: 'facebook', fileId })).status).toBe(409);
    expect((await call(designer, 'social-queue-publish', { id, platform: 'facebook', fileId })).status).toBe(403);
    expect((await call(manager, 'social-queue-publish', { id, platform: 'youtube', fileId })).status).toBe(400);
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId, runAt: hours(-2) })).status).toBe(400);
    expect(await taskStatus(id)).toBe('approved');
    expect(await drain()).toMatchObject({ enabled: true, published: 0 });
    expect(requests).toHaveLength(0);
  });

  it('reports every platform with its own connection state, connected or not', async () => {
    const { id } = await approvedTask('Platform states');
    await pool.execute("DELETE FROM hostinger_social_accounts WHERE platform = 'instagram'");
    const seen = (await call(manager, 'social-publishing', { id })).body;
    expect(seen.accounts.map((a: { platform: string; connected: boolean }) => [a.platform, a.connected]).toSorted()).toEqual([['facebook', true], ['instagram', false], ['youtube', true]]);
    expect((await call(admin, 'social-save-account', { platform: 'instagram', accountId: '1234', accessToken: 'synthetic-token' })).status).toBe(200);
  });

  it('keeps work forwarded to the Head out of publishing until the Head approves it', async () => {
    const id: string = (await call(manager, 'social-create', { title: 'Head decides', category: 'social_media', priority: 'high', assigneeId: editor, instructions: 'Post for the page', startAt: hours(-1), deadline: hours(48), target: 1 })).body.id;
    await change(editor, { id, action: 'start' });
    await change(editor, { id, action: 'submit', delivered: 1, file: { name: 'post.jpg', mime: 'image/jpeg', data: jpg.toString('base64') } });
    await change(manager, { id, action: 'review' });
    expect((await change(manager, { id, action: 'forward' })).status).toBe(200);
    expect(await taskStatus(id)).toBe('head_review');
    const fileId: string = (await call(manager, 'social-detail', { id })).body.files[0].id;
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId })).status).toBe(409);
    expect((await change(manager, { id, action: 'publish', platforms: ['facebook'], urls: { facebook: 'https://facebook.com/p/1' } })).status).toBe(409);
    expect((await change(manager, { id, action: 'approve', quality: 5 })).status).toBe(409);
    expect((await change(head, { id, action: 'approve', quality: 5 })).status).toBe(200);
    expect(await taskStatus(id)).toBe('approved');
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId, runAt: hours(5) })).status).toBe(200);
    expect((await call(manager, 'social-cancel-publish', { id, platform: 'facebook' })).status).toBe(200);
  });

  it("lets a Manager publish their own work once the Head has approved it, but never review it", async () => {
    const id: string = (await call(head, 'social-create', { title: 'Manager made this', category: 'social_media', priority: 'high', assigneeId: manager, instructions: 'Post for the page', startAt: hours(-1), deadline: hours(48), target: 1 })).body.id;
    await change(manager, { id, action: 'start' });
    await change(manager, { id, action: 'submit', delivered: 1, file: { name: 'post.jpg', mime: 'image/jpeg', data: jpg.toString('base64') } });
    expect((await change(manager, { id, action: 'review' })).status).toBe(409);
    const fileId: string = (await call(manager, 'social-detail', { id })).body.files[0].id;
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId })).status).toBe(409);
    await change(head, { id, action: 'review' });
    expect((await change(manager, { id, action: 'approve', quality: 5 })).status).toBe(409);
    expect((await change(head, { id, action: 'approve', quality: 5 })).status).toBe(200);
    expect((await call(manager, 'social-publishing', { id })).body.canManage).toBe(true);
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId, runAt: hours(5) })).status).toBe(200);
    expect(await taskStatus(id)).toBe('scheduled');
    expect((await call(manager, 'social-cancel-publish', { id, platform: 'facebook' })).status).toBe(200);
  });

  it("does not let an employee publish their own approved work", async () => {
    const { id, fileId } = await approvedTask('Editor cannot publish');
    expect((await call(editor, 'social-publishing', { id })).body.canManage).toBe(false);
    expect((await call(editor, 'social-queue-publish', { id, platform: 'facebook', fileId })).status).toBeGreaterThanOrEqual(400);
    expect(await taskStatus(id)).toBe('approved');
  });

  it('limits copy suggestions to approved content and never publishes when generating',async()=>{
    const id:string=(await call(manager,'social-create',{title:'Kitchen · private name',category:'social_media',priority:'high',assigneeId:editor,instructions:'private notes',startAt:hours(-1),deadline:hours(48),target:1})).body.id;
    await change(editor,{id,action:'start'});
    expect((await call(editor,'social-growth',{op:'notes',id,points:'Compact modular kitchen'})).status).toBe(200);
    expect((await call(manager,'social-growth',{op:'ideas',id})).status).toBe(403);
    await change(editor,{id,action:'submit',delivered:1,file:{name:'post.jpg',mime:'image/jpeg',data:jpg.toString('base64')}});
    await change(manager,{id,action:'review'});await change(manager,{id,action:'approve',quality:5});
    expect((await call(editor,'social-growth',{op:'ideas',id})).status).toBe(403);
    expect((await call(editor,'social-growth',{op:'notes',id,points:'changed'})).status).toBe(403);
    const reply=await call(manager,'social-growth',{op:'ideas',id});
    expect(reply.status).toBe(200);
    expect(reply.body.ideas.youtube).toHaveLength(3);
    expect(reply.body.ideas.instagram[0].tags).toContain('ModularKitchen');
    expect(JSON.stringify(reply.body)).not.toContain('private');
    expect(requests).toHaveLength(0);
  });
  it('schedules, moves and publishes a Facebook photo story only once',async()=>{
    const {id,fileId}=await approvedTask('Photo Story');
    const previous=hours(3),runAt=hours(5);
    expect((await call(manager,'social-queue-publish',{id,fileId,platform:'facebook',format:'story',account:'missing'})).status).toBe(409);
    expect((await call(manager,'social-queue-publish',{id,fileId,platform:'facebook',format:'story',runAt:previous})).status).toBe(200);
    const move={op:'move',jobs:[{id,platform:'facebook',previous,runAt}]};
    expect((await call(editor,'social-growth',move)).status).toBe(403);
    expect((await call(manager,'social-growth',move)).status).toBe(200);
    expect((await call(manager,'social-growth',move)).status).toBe(409);
    await pool.execute('UPDATE hostinger_social_publish_jobs SET run_at=UTC_TIMESTAMP() WHERE task_id=?',[id]);
    replies=[{json:{id:'pic1'}},{json:{success:true,post_id:'story1'}}];
    expect(await drain()).toMatchObject({published:1});
    expect(await drain()).toMatchObject({published:0});
    expect(requests[1]?.url).toContain('/photo_stories');
  });
  it('posts a queued Facebook photo once, records the real link and lets the task be completed', async () => {
    const { id, fileId } = await approvedTask('Facebook post');
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId, caption: 'New project' })).status).toBe(200);
    expect(await taskStatus(id)).toBe('scheduled');
    expect((await change(manager, { id, action: 'complete' })).status).toBe(409);
    replies = [{ json: { id: '9', post_id: '1234_55' } }];
    expect(await drain()).toMatchObject({ published: 1, failed: 0 });
    expect(requests).toHaveLength(1);
    const body = requests[0]?.body;
    if (!(body instanceof FormData)) throw new Error('Expected a form upload');
    expect(body.get('access_token')).toBe('synthetic-token');
    expect(body.get('caption')).toBe('New project');
    const source = body.get('source');
    if (!(source instanceof Blob)) throw new Error('Expected the file');
    expect(Buffer.from(await source.arrayBuffer()).equals(jpg)).toBe(true);
    expect(await job(id, 'facebook')).toMatchObject({ status: 'published', url: 'https://www.facebook.com/1234_55' });
    expect(await taskStatus(id)).toBe('published');
    const detail = (await call(editor, 'social-detail', { id })).body;
    expect(detail.publications[0]).toMatchObject({ platform: 'facebook', status: 'published', url: 'https://www.facebook.com/1234_55' });
    expect(detail.events.at(-1)).toMatchObject({ action: 'auto_published' });
    await drain();
    expect(requests).toHaveLength(1);
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId })).status).toBe(409);
    expect((await change(manager, { id, action: 'complete' })).status).toBe(200);
    const listed = (await call(editor, 'social-publishing', { id })).body;
    expect(listed.jobs).toHaveLength(1);
    expect(JSON.stringify(listed)).not.toContain('synthetic');
    expect((await call(designer, 'social-publishing', { id })).status).toBe(403);
  });

  it('queues several photos, a thumbnail rule and tags with one post, and sends the photos together', async () => {
    const { id, fileId } = await approvedTask('Facebook carousel');
    const second: string = (await call(manager, 'social-upload', { id, kind: 'brief', file: { name: 'second.jpg', mime: 'image/jpeg', data: jpg.toString('base64') } }, { 'x-crm-upload': 'social' })).body.id;
    const other = await approvedTask('Another task');
    // A file of another task, the same file twice, and a thumbnail on a photo are all refused.
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId, extraFileIds: [other.fileId] })).status).toBe(400);
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId, extraFileIds: [fileId] })).status).toBe(400);
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId, thumbnailFileId: second })).status).toBe(400);
    expect(await job(id, 'facebook')).toBeUndefined();
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId, caption: 'Before and after', extraFileIds: [second], tags: ['Interior Design', '#villa', 'villa'] })).status).toBe(200);
    const listed = (await call(editor, 'social-publishing', { id })).body;
    expect(listed.jobs[0]).toMatchObject({ extraFiles: ['second.jpg'], thumbnailName: null, tags: ['Interior Design', 'villa'] });
    replies = [{ json: { id: '11' } }, { json: { id: '12' } }, { json: { id: '1234_77' } }];
    expect(await drain()).toMatchObject({ published: 1, failed: 0 });
    expect(requests.map((r) => new URL(r.url).pathname)).toEqual(['/v21.0/1234/photos', '/v21.0/1234/photos', '/v21.0/1234/feed']);
    const post = requests[2]?.body;
    if (!(post instanceof URLSearchParams)) throw new Error('Expected form fields');
    expect(post.get('message')).toBe('Before and after\n\n#InteriorDesign #villa');
    expect(post.get('attached_media')).toBe('[{"media_fbid":"11"},{"media_fbid":"12"}]');
    expect(await job(id, 'facebook')).toMatchObject({ status: 'published', url: 'https://www.facebook.com/1234_77' });
  });

  it('waits for the chosen time, and a cancelled post returns the task to Approved', async () => {
    const { id, fileId } = await approvedTask('Later post');
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId, runAt: hours(5) })).status).toBe(200);
    await drain();
    expect(requests).toHaveLength(0);
    expect((await call(editor, 'social-cancel-publish', { id, platform: 'facebook' })).status).toBe(403);
    expect((await call(manager, 'social-cancel-publish', { id, platform: 'facebook' })).status).toBe(200);
    expect(await taskStatus(id)).toBe('approved');
    expect((await call(manager, 'social-detail', { id })).body.publications).toHaveLength(0);
    // The cancelled post stays on record and can be queued again.
    expect((await job(id, 'facebook')).status).toBe('cancelled');
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId, runAt: hours(6) })).status).toBe(200);
    expect((await job(id, 'facebook')).status).toBe('pending');
    await call(manager, 'social-cancel-publish', { id, platform: 'facebook' });
  });

  it('marks a clear refusal as failed, tells the manager, and allows queueing again', async () => {
    const { id, fileId } = await approvedTask('Refused post');
    await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId });
    replies = [{ status: 400, json: { error: { code: 190, message: 'provider text that must not be stored' } } }];
    expect(await drain()).toMatchObject({ published: 0, failed: 1 });
    expect(await job(id, 'facebook')).toMatchObject({ status: 'failed', failure: 'auth' });
    expect(await taskStatus(id)).toBe('scheduled');
    const [n] = await pool.query<mysql.RowDataPacket[]>('SELECT title,body FROM notifications WHERE user_id = ?', [manager]);
    expect(n.map((r) => r.title)).toContain('Social post was not published');
    expect(JSON.stringify(n)).not.toContain('provider text');
    await drain();
    expect(requests).toHaveLength(1);
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId })).status).toBe(200);
    expect(await job(id, 'facebook')).toMatchObject({ status: 'pending', attempts: 0, failure: null });
    await call(manager, 'social-cancel-publish', { id, platform: 'facebook' });
  });

  it('never resends a post whose outcome is unknown; a person checks and records what happened', async () => {
    const { id, fileId } = await approvedTask('Lost reply');
    await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId });
    replies = [new Error('socket hang up')];
    await drain();
    expect(await job(id, 'facebook')).toMatchObject({ status: 'needs_check', failure: 'outcome-unknown' });
    await drain();
    expect(requests).toHaveLength(1);
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId })).status).toBe(409);
    expect((await call(manager, 'social-cancel-publish', { id, platform: 'facebook' })).status).toBe(409);
    expect((await call(editor, 'social-resolve-publish', { id, platform: 'facebook', outcome: 'not_published' })).status).toBe(403);
    expect((await call(manager, 'social-resolve-publish', { id, platform: 'facebook', outcome: 'published' })).status).toBe(400);
    expect((await call(manager, 'social-resolve-publish', { id, platform: 'facebook', outcome: 'not_published' })).status).toBe(200);
    expect(await job(id, 'facebook')).toMatchObject({ status: 'pending', attempts: 0 });
    replies = [new Error('socket hang up')];
    await drain();
    expect((await call(manager, 'social-resolve-publish', { id, platform: 'facebook', outcome: 'published', url: 'https://www.facebook.com/1234_77' })).status).toBe(200);
    expect(await job(id, 'facebook')).toMatchObject({ status: 'published', url: 'https://www.facebook.com/1234_77' });
    expect(await taskStatus(id)).toBe('published');
  });

  it('parks a post left "sending" by a crash instead of sending it again', async () => {
    const { id, fileId } = await approvedTask('Crashed send');
    await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId });
    await pool.execute("UPDATE hostinger_social_publish_jobs SET status='sending',attempts=1,claimed_at=TIMESTAMPADD(MINUTE,-30,UTC_TIMESTAMP(6)) WHERE task_id = ?", [id]);
    await drain();
    expect(requests).toHaveLength(0);
    expect(await job(id, 'facebook')).toMatchObject({ status: 'needs_check' });
  });

  it('retries a rate-limited post later, three attempts at most', async () => {
    const { id, fileId } = await approvedTask('Busy platform');
    await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId });
    for (const attempt of [1, 2]) {
      replies = [{ status: 429, json: {} }];
      await drain();
      const waiting = await job(id, 'facebook');
      expect(waiting).toMatchObject({ status: 'pending', attempts: attempt, failure: 'rate-limit' });
      expect(new Date(`${String(waiting?.run_at).replace(' ', 'T')}Z`).getTime()).toBeGreaterThan(Date.now() + 10 * 60000);
      await pool.execute('UPDATE hostinger_social_publish_jobs SET run_at=UTC_TIMESTAMP(6) WHERE task_id = ?', [id]);
    }
    replies = [{ status: 429, json: {} }];
    await drain();
    expect(await job(id, 'facebook')).toMatchObject({ status: 'failed', attempts: 3, failure: 'rate-limit' });
    await call(manager, 'social-cancel-publish', { id, platform: 'facebook' });
  });

  it('gives Instagram a working media link only while the post is being sent', async () => {
    const { id, fileId } = await approvedTask('Instagram post');
    expect((await call(manager, 'social-queue-publish', { id, platform: 'instagram', fileId, caption: 'Living room' })).status).toBe(200);
    let mediaUrl = '';
    replies = [
      async () => {
        const fields = requests.at(-1)?.body;
        if (!(fields instanceof URLSearchParams)) throw new Error('Expected form fields');
        mediaUrl = fields.get('image_url') ?? '';
        // Instagram downloads the picture from the CRM at this point.
        const media = await handler(new Request(mediaUrl));
        expect(media.status).toBe(200);
        expect(media.headers.get('content-type')).toBe('image/jpeg');
        expect(Buffer.from(await media.arrayBuffer()).equals(jpg)).toBe(true);
        return { json: { id: 'c1' } };
      },
      { json: { status_code: 'FINISHED' } }, { json: { id: 'm1' } }, { json: { permalink: 'https://www.instagram.com/p/xyz/' } },
    ];
    expect(await drain()).toMatchObject({ published: 1 });
    expect(mediaUrl.startsWith(`${origin}/api/public/hostinger-social-media/`)).toBe(true);
    expect(await job(id, 'instagram')).toMatchObject({ status: 'published', url: 'https://www.instagram.com/p/xyz/' });
    expect((await handler(new Request(mediaUrl))).status).toBe(404);
    expect((await handler(new Request(`${origin}/api/public/hostinger-social-media/${'a'.repeat(43)}/media.jpg`))).status).toBe(404);
    expect((await handler(new Request(mediaUrl, { method: 'POST', body: '{}' }))).status).toBe(405);
    const [links] = await pool.query<mysql.RowDataPacket[]>('SELECT COUNT(*) n FROM hostinger_social_media_links');
    expect(Number(links[0]?.n)).toBe(0);
  });

  it('sends nothing once Super Admin switches posting off', async () => {
    const { id, fileId } = await approvedTask('Switched off');
    await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId });
    expect((await call(admin, 'social-set-publishing', { enabled: false })).status).toBe(200);
    expect(await drain()).toMatchObject({ enabled: false, published: 0 });
    expect(requests).toHaveLength(0);
    expect(await job(id, 'facebook')).toMatchObject({ status: 'pending' });
    await call(admin, 'social-set-publishing', { enabled: true });
    await call(manager, 'social-cancel-publish', { id, platform: 'facebook' });
  });

  it('lets only Super Admin test saved settings, and reports the reason without provider text', async () => {
    expect((await call(manager, 'social-test-account', { platform: 'facebook' })).status).toBe(403);
    replies = [{ json: { name: 'Interior Home Expert' } }];
    expect((await call(admin, 'social-test-account', { platform: 'facebook' })).body).toEqual({ ok: true, name: 'Interior Home Expert' });
    replies = [{ status: 400, json: { error: { code: 190, message: 'provider text' } } }];
    expect((await call(admin, 'social-test-account', { platform: 'instagram' })).body).toEqual({ ok: false, reason: 'auth' });
    await pool.execute("DELETE FROM hostinger_social_accounts WHERE platform='youtube'");
    expect((await call(admin, 'social-test-account', { platform: 'youtube' })).status).toBe(409);
  });
  /** An approved task of either category with one submitted file. */
  async function approved(title: string, category: string, file: { name: string; mime: string; data: Buffer }) {
    const id: string = (await call(manager, 'social-create', { title, category, priority: 'high', assigneeId: editor, instructions: 'Publish this', startAt: hours(-1), deadline: hours(48), target: 1 })).body.id;
    await change(editor, { id, action: 'start' });
    expect((await change(editor, { id, action: 'submit', delivered: 1, file: { name: file.name, mime: file.mime, data: file.data.toString('base64') } })).status).toBe(200);
    await change(manager, { id, action: 'review' });
    expect((await change(manager, { id, action: 'approve', quality: 5 })).status).toBe(200);
    const fileId: string = (await call(manager, 'social-detail', { id })).body.files[0].id;
    return { id, fileId };
  }
  const listed = async (id: string, platform: string) => (await call(manager, 'social-publishing', { id })).body.jobs.find((j: { platform: string }) => j.platform === platform);

  it('offers each platform its own formats and refuses files that do not fit the chosen one', async () => {
    await call(admin, 'social-set-publishing', { enabled: true });
    for (const platform of ['facebook', 'instagram', 'youtube']) expect((await call(admin, 'social-save-account', { platform, accountId: '1234', accessToken: 'synthetic-token' })).status).toBe(200);
    const { id, fileId } = await approved('Format rules', 'social_media', { name: 'post.jpg', mime: 'image/jpeg', data: jpg });
    expect((await call(manager, 'social-publishing', { id })).body.formats).toEqual({ youtube: ['video', 'short'], facebook: ['image', 'text', 'video', 'reel', 'multi_image', 'story'], instagram: ['image', 'reel', 'carousel', 'story'] });
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId, format: 'reel' })).status).toBe(400);
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId, format: 'multi_image' })).status).toBe(400);
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId, format: 'text', caption: 'Hello' })).status).toBe(400);
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', format: 'text' })).status).toBe(400);
    expect((await call(manager, 'social-queue-publish', { id, platform: 'instagram', fileId, format: 'short' })).status).toBe(400);
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId, format: 'image', visibility: 'private' })).status).toBe(400);
    expect(requests).toHaveLength(0);
    expect(await taskStatus(id)).toBe('approved');
  });

  it('publishes a Facebook text post without a file', async () => {
    const { id } = await approved('Text post', 'social_media', { name: 'note.jpg', mime: 'image/jpeg', data: jpg });
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', format: 'text', caption: 'We are open on Sunday', tags: ['interiors'] })).status).toBe(200);
    expect(await listed(id, 'facebook')).toMatchObject({ format: 'text', status: 'pending', fileId: null });
    replies = [{ json: { id: '1234_900' } }];
    expect(await drain()).toMatchObject({ published: 1, failed: 0 });
    expect(requests[0]?.url).toBe('https://graph.facebook.com/v21.0/1234/feed');
    expect(String(requests[0]?.body)).toContain('message=We+are+open+on+Sunday');
    expect(await listed(id, 'facebook')).toMatchObject({ status: 'published', externalId: '1234_900', url: 'https://www.facebook.com/1234_900' });
  });

  it('checks a YouTube Short before queueing, then sends it with the chosen visibility', async () => {
    const long = await approved('Long video', 'social_media', { name: 'long.mp4', mime: 'video/mp4', data: mp4(400, 1080, 1920) });
    expect((await call(manager, 'social-queue-publish', { id: long.id, platform: 'youtube', fileId: long.fileId, format: 'short' })).body.error).toContain('3 minutes');
    const wide = await approved('Wide video', 'social_media', { name: 'wide.mp4', mime: 'video/mp4', data: mp4(40, 1920, 1080) });
    expect((await call(manager, 'social-queue-publish', { id: wide.id, platform: 'youtube', fileId: wide.fileId, format: 'short' })).body.error).toContain('vertical');
    // The same wide video is fine as a regular video.
    expect((await call(manager, 'social-queue-publish', { id: wide.id, platform: 'youtube', fileId: wide.fileId, format: 'video', runAt: hours(5) })).status).toBe(200);
    await call(manager, 'social-cancel-publish', { id: wide.id, platform: 'youtube' });
    const { id, fileId } = await approved('Short video', 'social_media', { name: 'short.mp4', mime: 'video/mp4', data: mp4(45, 1080, 1920) });
    expect((await call(manager, 'social-queue-publish', { id, platform: 'youtube', fileId, format: 'short', visibility: 'unlisted', title: 'Kitchen in 45 seconds', caption: 'Before and after' })).status).toBe(200);
    expect(await listed(id, 'youtube')).toMatchObject({ format: 'short', visibility: 'unlisted' });
    replies = [{ json: { id: 'yt-short-1' } }];
    expect(await drain()).toMatchObject({ published: 1, failed: 0 });
    const sent = requests[0]?.body;
    if (!(sent instanceof Blob)) throw new Error('Expected the upload body');
    const text = await sent.text();
    expect(text).toContain('"privacyStatus":"unlisted"');
    expect(text).toContain('#Shorts');
    expect(await listed(id, 'youtube')).toMatchObject({ status: 'published', externalId: 'yt-short-1', url: 'https://www.youtube.com/watch?v=yt-short-1' });
  });

  it('publishes a Facebook Reel and shows it as processing once the video has left the server', async () => {
    const { id, fileId } = await approved('Reel', 'social_media', { name: 'reel.mp4', mime: 'video/mp4', data: mp4(20, 1080, 1920) });
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId, format: 'reel', caption: 'Site visit' })).status).toBe(200);
    let seen: unknown = null;
    replies = [
      { json: { video_id: 'reel-7', upload_url: 'https://rupload.facebook.com/video-upload/v21.0/reel-7' } },
      { json: { success: true } },
      async () => { seen = await listed(id, 'facebook'); return { json: { success: true } }; },
    ];
    expect(await drain()).toMatchObject({ published: 1, failed: 0 });
    expect(seen).toMatchObject({ status: 'sending', stage: 'processing' });
    expect(requests.map((r) => r.url)).toEqual(['https://graph.facebook.com/v21.0/1234/video_reels', 'https://rupload.facebook.com/video-upload/v21.0/reel-7', 'https://graph.facebook.com/v21.0/1234/video_reels']);
    expect(await listed(id, 'facebook')).toMatchObject({ format: 'reel', status: 'published', stage: null, url: 'https://www.facebook.com/reel/reel-7' });
  });

  it('keeps a log of every attempt with the platform\'s own reason for the manager only, and refuses a hand-recorded link while a post is queued', async () => {
    const { id, fileId } = await approvedTask('Logged post');
    const future = hours(6);
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId, runAt: future })).status).toBe(200);
    // Not due yet: nothing is sent, and the platform cannot be recorded by hand in the meantime.
    expect(await drain()).toMatchObject({ published: 0, failed: 0 });
    expect(requests).toHaveLength(0);
    expect((await change(manager, { id, action: 'publish', platforms: ['facebook'], urls: { facebook: 'https://www.facebook.com/x/posts/1' } })).status).toBe(409);
    // Due with nobody signed in: the timer's pass sends it. A busy platform is tried again, then the post goes out.
    await pool.execute('UPDATE hostinger_social_publish_jobs SET run_at=UTC_TIMESTAMP(6) WHERE task_id = ?', [id]);
    replies = [{ status: 429, json: { error: { code: 4, message: 'Application request limit reached' } } }];
    await drain();
    await pool.execute('UPDATE hostinger_social_publish_jobs SET run_at=UTC_TIMESTAMP(6) WHERE task_id = ?', [id]);
    replies = [{ json: { id: 'photo-9', post_id: 'page-1_post-9' } }];
    expect(await drain()).toMatchObject({ published: 1 });
    const seen = (await call(manager, 'social-publishing', { id })).body;
    expect(seen.jobs[0]).toMatchObject({ platform: 'facebook', status: 'published', attempts: 2 });
    expect(seen.jobs[0].externalId).toBeTruthy();
    expect(seen.jobs[0].url).toMatch(/^https:/);
    expect(seen.log.map((l: { outcome: string }) => l.outcome).toSorted()).toEqual(['published', 'retry']);
    expect(seen.log.find((l: { outcome: string }) => l.outcome === 'retry')).toMatchObject({ platform: 'facebook', attempt: 1, reason: 'rate-limit', detail: 'Application request limit reached' });
    expect((await call(editor, 'social-publishing', { id })).body.log).toEqual([]);
  });

  it('tracks each platform on its own: a failed one is sent again without touching the one already published', async () => {
    const { id, fileId } = await approved('Two platforms', 'social_media', { name: 'both.mp4', mime: 'video/mp4', data: mp4(30, 1920, 1080) });
    expect((await call(manager, 'social-queue-publish', { id, platform: 'youtube', fileId, format: 'video' })).status).toBe(200);
    expect((await call(manager, 'social-queue-publish', { id, platform: 'facebook', fileId, format: 'video' })).status).toBe(200);
    replies = [{ status: 400, json: { error: { code: 100 } } }, { json: { id: 'yt-both' } }];
    await drain();
    const after = [await listed(id, 'facebook'), await listed(id, 'youtube')];
    expect(after.map((j) => String(j.status)).toSorted((x, y) => x.localeCompare(y))).toEqual(['failed', 'published']);
    const failed = after.find((j) => j.status === 'failed').platform, done = after.find((j) => j.status === 'published').platform;
    expect((await call(editor, 'social-retry-publish', { id, platform: failed })).status).toBe(403);
    expect((await call(manager, 'social-retry-publish', { id, platform: done })).status).toBe(409);
    expect((await call(manager, 'social-queue-publish', { id, platform: done, fileId })).status).toBe(409);
    expect((await call(manager, 'social-retry-publish', { id, platform: failed })).status).toBe(200);
    requests = [];
    replies = [{ json: { id: 'second-try' } }];
    expect(await drain()).toMatchObject({ published: 1, failed: 0 });
    expect(requests).toHaveLength(1);
    expect((await listed(id, failed)).status).toBe('published');
    expect((await call(manager, 'social-retry-publish', { id, platform: failed })).status).toBe(409);
    expect((await call(manager, 'social-detail', { id })).body.publications.map((p: { status: string }) => p.status)).toEqual(['published', 'published']);
  });

  it('publishes marketing work too, while a marketing task can still close as an internal delivery', async () => {
    const posted = await approved('Festival offer', 'marketing', { name: 'offer.jpg', mime: 'image/jpeg', data: jpg });
    expect((await call(manager, 'social-queue-publish', { id: posted.id, platform: 'facebook', fileId: posted.fileId, format: 'image', caption: 'Festival offer' })).status).toBe(200);
    // Waiting for a platform, it cannot be closed; once the platform confirms, it can.
    expect((await change(manager, { id: posted.id, action: 'complete' })).status).toBe(409);
    replies = [{ json: { id: '5', post_id: '1234_marketing' } }];
    expect(await drain()).toMatchObject({ published: 1 });
    expect(await taskStatus(posted.id)).toBe('published');
    expect((await change(manager, { id: posted.id, action: 'complete' })).status).toBe(200);
    const internal = await approved('Printed brochure', 'marketing', { name: 'brochure.jpg', mime: 'image/jpeg', data: jpg });
    expect((await change(manager, { id: internal.id, action: 'complete' })).status).toBe(200);
  });
});
