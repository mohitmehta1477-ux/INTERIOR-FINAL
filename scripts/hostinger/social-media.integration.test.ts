import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';
import { byteRange, uploadLimitBytes, uploadLimits, validMagic } from '../../deploy/hostinger/mysql/social-rules.mjs';
import { cleanSocialUploads, socialFileBlob, socialFileSource } from '../../deploy/hostinger/mysql/social-media.mjs';
import { linkSocialHrms } from './social-hrms';

const socketPath = process.env['HOSTINGER_TEST_SOCKET'];
const MB = 1024 * 1024;
const hours = (n: number) => new Date(Date.now() + n * 3600000).toISOString();
const mp4 = (size: number) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypmp42'), randomBytes(size - 12)]);
const png = (size: number) => Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), randomBytes(size - 8)]);
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

describe('Social media file rules', () => {
  it('keeps each kind of file within the limit the Super Admin set, and never above the server ceiling', () => {
    expect(uploadLimits(undefined, {})).toEqual({ videoMb: 2048, imageMb: 50, documentMb: 50, ceilingMb: 20480 });
    const limits = uploadLimits('{"videoMb":5000,"imageMb":20,"documentMb":10}', { SOCIAL_UPLOAD_MAX_MB: '4096' });
    expect(limits).toEqual({ videoMb: 4096, imageMb: 20, documentMb: 10, ceilingMb: 4096 });
    expect(uploadLimitBytes('video/mp4', limits)).toBe(4096 * MB);
    expect(uploadLimitBytes('video/quicktime', limits)).toBe(4096 * MB);
    expect(uploadLimitBytes('image/jpeg', limits)).toBe(20 * MB);
    expect(uploadLimitBytes('application/pdf', limits)).toBe(10 * MB);
  });
  it('accepts a file only when its first bytes match its type', () => {
    expect(validMagic('video/mp4', mp4(64))).toBe(true);
    expect(validMagic('video/quicktime', mp4(64))).toBe(true);
    expect(validMagic('video/mp4', png(64))).toBe(false);
    expect(validMagic('image/png', png(64))).toBe(true);
    expect(validMagic('text/html', Buffer.from('<html>'))).toBe(false);
  });
  it('reads the part of a file a player asks for', () => {
    expect(byteRange(null, 100)).toBeNull();
    expect(byteRange('bytes=0-9', 100)).toEqual({ start: 0, end: 9 });
    expect(byteRange('bytes=90-', 100)).toEqual({ start: 90, end: 99 });
    expect(byteRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(byteRange('bytes=50-500', 100)).toEqual({ start: 50, end: 99 });
    expect(byteRange('bytes=100-', 100)).toBe(false);
    expect(byteRange('lines=1-2', 100)).toBe(false);
  });
});

describe.skipIf(!socketPath)('Hostinger large social media uploads on isolated MySQL and private disk storage', () => {
  let pool: mysql.Pool, handler: (r: Request) => Promise<Response>;
  const origin = 'https://crm.example.invalid';
  const admin = randomUUID(), head = randomUUID(), manager = randomUUID(), editor = randomUUID(), designer = randomUUID(), outsider = randomUUID();
  const social = randomUUID(), design = randomUUID();
  const tokens = new Map<string, string>();
  const before = { dir: process.env['HOSTINGER_MEDIA_DIR'], chunk: process.env['SOCIAL_UPLOAD_CHUNK_MB'] };
  const mediaDir = mkdtempSync(join(tmpdir(), 'crm-media-'));
  const cookie = (id: string) => `__Host-crm_session=${tokens.get(id)}`;
  async function call(id: string, action: string, data?: unknown, headers: Record<string, string> = {}) {
    const res = await handler(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin, cookie: cookie(id), ...headers }, body: JSON.stringify(data === undefined ? { action } : { action, data }) }));
    return { status: res.status, body: await res.json() };
  }
  async function piece(id: string, uploadId: string, offset: number, bytes: Uint8Array) {
    const res = await handler(new Request(`${origin}/api/hostinger/social-upload`, { method: 'POST', headers: { origin, cookie: cookie(id), 'x-upload-id': uploadId, 'x-upload-offset': String(offset), 'content-type': 'application/octet-stream' }, body: bytes }));
    return { status: res.status, body: await res.json() };
  }
  const open = (id: string, fileId: string, headers: Record<string, string> = {}) => handler(new Request(`${origin}/api/hostinger/social-media/${fileId}`, { headers: { cookie: cookie(id), ...headers } }));
  const start = (id: string, taskId: string, kind: string, bytes: Uint8Array, mime = 'video/mp4', name = 'clip.mp4') => call(id, 'social-upload-start', { id: taskId, kind, name, mime, size: bytes.length });
  /** Sends a whole file piece by piece, the way the browser does. */
  async function send(id: string, taskId: string, kind: string, bytes: Buffer, mime = 'video/mp4', name = 'clip.mp4') {
    const started = await start(id, taskId, kind, bytes, mime, name);
    expect(started.status).toBe(201);
    const { uploadId, chunkBytes } = started.body;
    for (let at = 0; at < bytes.length; at += chunkBytes) expect((await piece(id, uploadId, at, bytes.subarray(at, at + chunkBytes))).status).toBe(200);
    return { uploadId: String(uploadId), finish: await call(id, 'social-upload-finish', { uploadId }) };
  }
  const change = (id: string, data: unknown) => call(id, 'social-change', data, { 'x-crm-upload': 'social' });
  const link = (token: string) => handler(new Request(`${origin}/api/public/hostinger-social-media/${token}/media.mp4`));
  const parts = () => { try { return readdirSync(join(mediaDir, 'uploads')); } catch { return []; } };
  let task = '';

  beforeAll(async () => {
    process.env['HOSTINGER_MEDIA_DIR'] = mediaDir;
    process.env['SOCIAL_UPLOAD_CHUNK_MB'] = '1';
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('CREATE DATABASE social_media_test'); await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'social_media_test', multipleStatements: true, timezone: 'Z', dateStrings: true });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/all-additive-tables.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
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
    task = (await call(manager, 'social-create', { title: 'Site walkthrough', category: 'social_media', priority: 'high', assigneeId: editor, instructions: 'Sixty second reel', startAt: hours(-1), deadline: hours(48), target: 1 })).body.id;
  });
  afterAll(async () => {
    if (before.dir === undefined) delete process.env['HOSTINGER_MEDIA_DIR']; else process.env['HOSTINGER_MEDIA_DIR'] = before.dir;
    if (before.chunk === undefined) delete process.env['SOCIAL_UPLOAD_CHUNK_MB']; else process.env['SOCIAL_UPLOAD_CHUNK_MB'] = before.chunk;
    rmSync(mediaDir, { recursive: true, force: true });
    if (pool) { await pool.query('DROP DATABASE social_media_test'); await pool.end(); }
  });

  it('lets only the Super Admin change the size limits, and refuses a file above the limit for its type', async () => {
    expect((await call(editor, 'social-upload-limits')).body).toMatchObject({ videoMb: 2048, imageMb: 50, documentMb: 50, chunkBytes: MB, canEdit: false });
    expect((await call(outsider, 'social-upload-limits')).status).toBe(403);
    expect((await call(manager, 'social-save-upload-limits', { videoMb: 1, imageMb: 1, documentMb: 1 })).status).toBe(403);
    expect((await call(admin, 'social-save-upload-limits', { videoMb: 1, imageMb: 1, documentMb: 1 })).status).toBe(200);
    expect((await start(manager, task, 'brief', mp4(2 * MB))).status).toBe(413);
    expect((await call(admin, 'social-save-upload-limits', { videoMb: 999999999, imageMb: 1, documentMb: 1 })).status).toBe(400);
    expect((await call(admin, 'social-save-upload-limits', { videoMb: 4096, imageMb: 25, documentMb: 25 })).body).toMatchObject({ videoMb: 4096, imageMb: 25 });
    expect((await start(manager, task, 'brief', png(26 * MB), 'image/png', 'big.png')).status).toBe(413);
  });

  it('takes a video well over the old 10 MB limit in pieces, resumes after a failed piece and keeps it on private disk', async () => {
    const video = mp4(12 * MB + 345);
    const started = await start(manager, task, 'brief', video, 'video/mp4', 'reference.mp4');
    expect(started.body).toMatchObject({ chunkBytes: MB, received: 0 });
    const uploadId: string = started.body.uploadId;
    expect((await piece(manager, uploadId, 0, video.subarray(0, MB))).body).toEqual({ ok: true, received: MB });
    // A piece sent twice, out of order or cut short is refused and the reply says where to carry on from.
    expect(await piece(manager, uploadId, 0, video.subarray(0, MB))).toEqual({ status: 409, body: { ok: false, received: MB } });
    expect((await piece(manager, uploadId, 5 * MB, video.subarray(5 * MB, 6 * MB))).status).toBe(409);
    expect(await piece(manager, uploadId, MB, video.subarray(MB, MB + 1000))).toEqual({ status: 409, body: { ok: false, received: MB } });
    expect((await piece(manager, uploadId, MB, video.subarray(MB, 3 * MB))).status).toBe(409);
    // Someone else cannot add to it, and it cannot be closed while pieces are missing.
    expect((await piece(editor, uploadId, MB, video.subarray(MB, 2 * MB))).status).toBe(403);
    expect((await call(manager, 'social-upload-finish', { uploadId })).status).toBe(409);
    // After a failure the browser asks where the upload stands and continues from there.
    const status = (await call(manager, 'social-upload-status', { uploadId })).body;
    expect(status).toMatchObject({ status: 'uploading', received: MB, size: video.length });
    for (let at = status.received; at < video.length; at += MB) expect((await piece(manager, uploadId, at, video.subarray(at, at + MB))).status).toBe(200);
    const finished = await call(manager, 'social-upload-finish', { uploadId });
    expect(finished.status).toBe(201);
    // Asking again (a retry after a lost reply) returns the same file instead of a second copy.
    expect((await call(manager, 'social-upload-finish', { uploadId })).body.id).toBe(finished.body.id);
    const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT LENGTH(f.bytes) in_database, s.storage_key, s.size FROM hostinger_social_files f JOIN hostinger_social_file_store s ON s.file_id=f.id WHERE f.id = ?', [finished.body.id]);
    expect(rows[0]).toMatchObject({ in_database: 0, size: video.length });
    expect(sha(readFileSync(join(mediaDir, 'social', String(rows[0]?.['storage_key']))))).toBe(sha(video));
    expect(parts()).toEqual([]);
    const listed = (await call(manager, 'social-library')).body.files;
    expect(listed).toEqual([expect.objectContaining({ id: finished.body.id, name: 'reference.mp4', kind: 'brief', size: video.length })]);
    expect((await call(manager, 'social-detail', { id: task })).body.files).toEqual([expect.objectContaining({ kind: 'brief', size: video.length })]);
  });

  it('streams a stored file only to people who may open its task, whole or in the range a player asks for', async () => {
    const fileId: string = (await call(manager, 'social-library')).body.files[0].id;
    const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT storage_key FROM hostinger_social_file_store WHERE file_id = ?', [fileId]);
    const onDisk = readFileSync(join(mediaDir, 'social', String(rows[0]?.['storage_key'])));
    const whole = await open(editor, fileId);
    expect(whole.status).toBe(200);
    expect(whole.headers.get('content-type')).toBe('video/mp4');
    expect(whole.headers.get('content-length')).toBe(String(onDisk.length));
    expect(whole.headers.get('cache-control')).toBe('private, no-store');
    expect(sha(new Uint8Array(await whole.arrayBuffer()))).toBe(sha(onDisk));
    const part = await open(manager, fileId, { range: 'bytes=1048576-1049599' });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe(`bytes 1048576-1049599/${onDisk.length}`);
    expect(Buffer.from(await part.arrayBuffer()).equals(onDisk.subarray(1048576, 1049600))).toBe(true);
    expect((await open(manager, fileId, { range: `bytes=${onDisk.length}-` })).status).toBe(416);
    expect((await open(designer, fileId)).status).toBe(403);
    expect((await open(outsider, fileId)).status).toBe(403);
    expect((await handler(new Request(`${origin}/api/hostinger/social-media/${fileId}`))).status).toBe(401);
    expect((await open(manager, fileId, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await open(manager, randomUUID())).status).toBe(404);
    expect((await open(manager, '..%2F..%2Fetc%2Fpasswd')).status).toBe(404);
    // The older whole-file reply is refused for stored files, so a large video is never read into memory.
    expect((await call(manager, 'social-file', { id: fileId })).status).toBe(409);
  });

  it('rejects a file that is not what it claims to be and deletes what was sent', async () => {
    const fake = Buffer.concat([Buffer.from('<html><script>alert(1)</script>'), randomBytes(MB)]);
    const sent = await send(manager, task, 'brief', fake, 'video/mp4', 'fake.mp4');
    expect(sent.finish.status).toBe(400);
    expect(parts()).toEqual([]);
    expect((await call(manager, 'social-upload-status', { uploadId: sent.uploadId })).body.status).toBe('rejected');
    expect((await call(manager, 'social-upload-start', { id: task, kind: 'brief', name: 'page.html', mime: 'text/html', size: 100 })).status).toBe(400);
    expect((await call(manager, 'social-library')).body.files).toHaveLength(1);
  });

  it('cancels an upload, removes its pieces and closes it', async () => {
    const video = mp4(3 * MB);
    const { uploadId } = (await start(manager, task, 'brief', video)).body;
    await piece(manager, uploadId, 0, video.subarray(0, MB));
    expect(parts()).toEqual([`${uploadId}.part`]);
    expect((await call(editor, 'social-upload-cancel', { uploadId })).status).toBe(403);
    expect((await call(manager, 'social-upload-cancel', { uploadId })).status).toBe(200);
    expect(parts()).toEqual([]);
    expect((await piece(manager, uploadId, MB, video.subarray(MB, 2 * MB))).status).toBe(409);
    expect((await call(manager, 'social-upload-finish', { uploadId })).status).toBe(409);
  });

  it('lets each person add only the files that are theirs to add, and submit work with a stored file', async () => {
    const clip = mp4(2 * MB);
    expect((await start(editor, task, 'brief', clip)).status).toBe(403);
    expect((await start(designer, task, 'work', clip)).status).toBe(403);
    expect((await start(editor, task, 'footage', clip)).status).toBe(403);
    // Work is added only while the employee is working on the task.
    expect((await start(editor, task, 'work', clip)).status).toBe(409);
    expect((await change(editor, { id: task, action: 'start' })).status).toBe(200);
    const reference: string = (await call(manager, 'social-library')).body.files[0].id;
    expect((await change(editor, { id: task, action: 'submit', delivered: 1, fileId: reference })).status).toBe(400);
    const work = await send(editor, task, 'work', clip, 'video/mp4', 'final-cut.mp4');
    expect(work.finish.status).toBe(201);
    expect((await change(editor, { id: task, action: 'submit', delivered: 1, fileId: work.finish.body.id })).status).toBe(200);
    expect((await start(editor, task, 'work', clip)).status).toBe(409);
    const files = (await call(manager, 'social-detail', { id: task })).body.files;
    expect(files.map((f: { name: string; kind: string }) => `${f.kind}:${f.name}`).toSorted()).toEqual(['brief:reference.mp4', 'work:final-cut.mp4']);
  });

  it('hands a stored file to publishing as a disk-backed file and through an expiring link, never in public storage', async () => {
    const [files] = await pool.query<mysql.RowDataPacket[]>("SELECT f.id FROM hostinger_social_files f WHERE f.name = 'final-cut.mp4'");
    const fileId = String(files[0]?.['id']);
    const source = await socialFileSource(pool, fileId, task);
    expect(source).toMatchObject({ mime: 'video/mp4', size: 2 * MB });
    expect(source?.bytes).toBeUndefined();
    const blob = await socialFileBlob(source);
    expect(blob.size).toBe(2 * MB);
    expect(blob.type).toBe('video/mp4');
    expect(await socialFileSource(pool, fileId, randomUUID())).toBeNull();
    const linkToken = randomBytes(32).toString('base64url');
    expect((await link(linkToken)).status).toBe(404);
    await pool.execute('INSERT INTO hostinger_social_media_links (token_hash,file_id,expires_at) VALUES (?,?,TIMESTAMPADD(HOUR,2,UTC_TIMESTAMP(6)))', [createHash('sha256').update(linkToken).digest('hex'), fileId]);
    const served = await link(linkToken);
    expect(served.status).toBe(200);
    expect(served.headers.get('content-disposition')).not.toContain('final-cut');
    expect((await served.arrayBuffer()).byteLength).toBe(2 * MB);
    await pool.execute('UPDATE hostinger_social_media_links SET expires_at = TIMESTAMPADD(MINUTE,-1,UTC_TIMESTAMP(6))');
    expect((await link(linkToken)).status).toBe(404);
  });

  it('lets only the manager delete a wrong file, removing it from the task and from disk', async () => {
    const id: string = (await call(manager, 'social-create', { title: 'Wrong upload', category: 'social_media', priority: 'low', assigneeId: editor, instructions: 'Reel', startAt: hours(-1), deadline: hours(48), target: 1 })).body.id;
    const sent = await send(manager, id, 'brief', mp4(2 * MB), 'video/mp4', 'wrong.mp4');
    expect(sent.finish.status).toBe(201);
    const fileId: string = sent.finish.body.id;
    const [stored] = await pool.query<mysql.RowDataPacket[]>('SELECT storage_key FROM hostinger_social_file_store WHERE file_id = ?', [fileId]);
    const onDisk = () => readdirSync(mediaDir, { recursive: true }).some((name) => String(name).includes(String(stored[0]?.['storage_key'])));
    expect(onDisk()).toBe(true);
    expect((await call(editor, 'social-delete-file', { id: fileId })).status).toBe(403);
    expect((await call(designer, 'social-delete-file', { id: fileId })).status).toBe(403);
    expect((await call(manager, 'social-delete-file', { id: fileId })).status).toBe(200);
    expect((await call(manager, 'social-detail', { id })).body.files).toHaveLength(0);
    expect(onDisk()).toBe(false);
    expect((await open(manager, fileId)).status).toBe(404);
    expect((await call(manager, 'social-delete-file', { id: fileId })).status).toBe(404);
  });

  it('closes uploads nobody continued for a day and deletes their pieces', async () => {
    await call(admin, 'social-save-upload-limits', { videoMb: 4096, imageMb: 25, documentMb: 25 });
    const video = mp4(2 * MB);
    const fresh = (await start(manager, task, 'brief', video)).body.uploadId;
    const old = (await start(manager, task, 'brief', video)).body.uploadId;
    await piece(manager, fresh, 0, video.subarray(0, MB));
    await piece(manager, old, 0, video.subarray(0, MB));
    await pool.execute('UPDATE hostinger_social_uploads SET updated_at = TIMESTAMPADD(HOUR,-25,UTC_TIMESTAMP(6)) WHERE id = ?', [old]);
    expect(await cleanSocialUploads(pool)).toEqual({ expired: 1 });
    expect(parts()).toEqual([`${fresh}.part`]);
    expect((await call(manager, 'social-upload-status', { uploadId: old })).body.status).toBe('expired');
    expect((await piece(manager, fresh, MB, video.subarray(MB))).status).toBe(200);
  });
});
