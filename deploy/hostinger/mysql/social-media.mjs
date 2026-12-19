/** Node-only: large social media files. A file is sent in pieces that are written straight to private disk storage,
 * so an upload can be resumed after a failure and a large video is never held in memory. MySQL keeps only what is known
 * about each file. Every step re-checks the session, the team and the person's part in the task. */
import {archive} from './studio-bin.mjs';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withTransaction } from './transaction.mjs';
import { SOCIAL_MIMES, byteRange, uploadChunkBytes, uploadLimitBytes, uploadLimits, validMagic } from './social-rules.mjs';
import { socialEvent, socialPermissions, socialScope, socialTask } from './social.mjs';
import { adCampaignOf } from './ads-task.mjs';
import { appendPart, freeBytes, keepPart, partHead, partSize, removePart, removeStored, storageKey, storedBlob, storedSize, storedStream } from './social-storage.mjs';

const SETTING = 'social_upload_limits';
const RESERVE = 500 * 1024 * 1024;
const MAX_FILES = 60;
const uuid = z.string().uuid();
const refuse = (code) => { throw new Error(code); };

async function limits(c, env = process.env) {
  const [rows] = await c.execute('SELECT value FROM app_settings WHERE `key` = ?', [SETTING]);
  return uploadLimits(rows[0]?.value, env);
}

/** The limits every team member's upload form shows; the Super Admin may change them. */
export async function socialUploadLimits(pool, token) {
  const a = await socialScope(pool, token);
  const free = a.superAdmin ? await freeBytes() : null;
  return { ...await limits(pool), chunkBytes: uploadChunkBytes(process.env), canEdit: a.superAdmin, ...(a.superAdmin ? { freeBytes: free } : {}) };
}

export async function saveSocialUploadLimits(pool, token, input) {
  const a = await socialScope(pool, token);
  if (!a.superAdmin) refuse('permission-denied');
  const ceiling = (await limits(pool)).ceilingMb;
  const size = z.number().int().min(1).max(ceiling);
  const d = z.object({ videoMb: size, imageMb: size, documentMb: size }).strict().parse(input);
  await pool.execute('INSERT INTO app_settings (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = UTC_TIMESTAMP(6)', [SETTING, JSON.stringify(d)]);
  return limits(pool);
}

/** Who may add which kind of file to a task: a reference file by whoever manages the task, raw footage by the
 * Videographer of its shoot, work by the employee while they are working on it. */
function allowed(a, t, kind) {
  if (kind === 'brief') { if (!socialPermissions(a, t).manager) refuse('permission-denied'); if (t.status === 'completed') refuse('social-transition-refused'); }
  else if (kind === 'footage') { if (!t.needs_shoot || t.videographer_id !== a.id) refuse('permission-denied'); if (!['pending', 'shooting'].includes(t.shoot_status)) refuse('social-transition-refused'); }
  else { if (t.assignee_id !== a.id) refuse('permission-denied'); if (t.status !== 'in_progress') refuse('social-transition-refused'); }
}

async function fileCount(c, taskId) {
  const [count] = await c.execute('SELECT COUNT(*) n FROM hostinger_social_files WHERE task_id = ?', [taskId]);
  return Number(count[0].n);
}

/** Opens an upload. Returns its ID and the piece size; nothing is stored yet. */
export async function startSocialUpload(pool, token, input) {
  const d = z.object({ id: uuid, kind: z.enum(['brief', 'footage', 'work']), name: z.string().trim().min(1).max(200), mime: z.enum(SOCIAL_MIMES), size: z.number().int().min(1) }).strict().parse(input);
  const free = await freeBytes();
  return withTransaction(pool, async (c) => {
    const a = await socialScope(c, token);
    const t = await socialTask(c, a, d.id, true);
    allowed(a, t, d.kind);
    if (d.size > uploadLimitBytes(d.mime, await limits(c))) refuse('social-file-too-large');
    if (free !== null && d.size + RESERVE > free) refuse('social-storage-full');
    if (await fileCount(c, t.id) >= MAX_FILES) refuse('social-file-limit');
    const id = randomUUID(), chunkBytes = uploadChunkBytes(process.env);
    await c.execute('INSERT INTO hostinger_social_uploads (id,task_id,user_id,kind,name,mime,size,chunk_size) VALUES (?,?,?,?,?,?,?,?)', [id, t.id, a.id, d.kind, d.name, d.mime, d.size, chunkBytes]);
    return { uploadId: id, chunkBytes, received: 0 };
  });
}

async function ownUpload(c, a, uploadId, lock = true) {
  const [rows] = await c.execute(`SELECT * FROM hostinger_social_uploads WHERE id = ?${lock ? ' FOR UPDATE' : ''}`, [uploadId]);
  const u = rows[0];
  if (!u || u.user_id !== a.id) refuse('permission-denied');
  return { ...u, size: Number(u.size), received: Number(u.received), chunk_size: Number(u.chunk_size) };
}

/** How much of an upload has arrived, so the browser can carry on from there after a failure. */
export async function socialUploadStatus(pool, token, input) {
  const { uploadId } = z.object({ uploadId: uuid }).strict().parse(input);
  const a = await socialScope(pool, token);
  const u = await ownUpload(pool, a, uploadId, false);
  return { status: u.status, received: u.received, size: u.size, chunkBytes: u.chunk_size, fileId: u.file_id ?? null };
}

/** Stores one piece. `body` is the request's own stream. The piece must start exactly where the upload stands;
 * otherwise the reply says where it stands and nothing is written. */
export async function receiveSocialChunk(pool, token, { uploadId, offset, body }) {
  const id = uuid.parse(uploadId), at = z.number().int().min(0).parse(offset);
  return withTransaction(pool, async (c) => {
    const a = await socialScope(c, token);
    const u = await ownUpload(c, a, id);
    if (u.status !== 'uploading') refuse('social-upload-closed');
    if (at !== u.received) return { ok: false, received: u.received };
    const expected = Math.min(u.chunk_size, u.size - u.received);
    if (expected <= 0 || !body) return { ok: false, received: u.received };
    const written = await appendPart(u.id, u.received, body, expected);
    if (written !== expected) {
      // A piece that arrived short or long is dropped whole, so the file can never hold a gap or extra bytes.
      await appendPart(u.id, u.received, new Blob([]).stream(), 0);
      return { ok: false, received: u.received };
    }
    const received = u.received + written;
    await c.execute('UPDATE hostinger_social_uploads SET received = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [received, u.id]);
    return { ok: true, received };
  });
}

/** Closes a complete upload: checks the file is what it claims to be, moves it to private storage and adds it to the task. */
export async function finishSocialUpload(pool, token, input) {
  const { uploadId } = z.object({ uploadId: uuid }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await socialScope(c, token);
    const u = await ownUpload(c, a, uploadId);
    if (u.status === 'complete') return { id: u.file_id };
    if (u.status !== 'uploading') refuse('social-upload-closed');
    const t = await socialTask(c, a, u.task_id, true);
    allowed(a, t, u.kind);
    if (u.received !== u.size || await partSize(u.id) !== u.size) refuse('social-upload-incomplete');
    if (!validMagic(u.mime, await partHead(u.id))) { await removePart(u.id); await c.execute("UPDATE hostinger_social_uploads SET status='rejected', updated_at=UTC_TIMESTAMP(6) WHERE id = ?", [u.id]); return { rejected: true }; }
    if (await fileCount(c, t.id) >= MAX_FILES) refuse('social-file-limit');
    const fileId = randomUUID(), key = storageKey(fileId);
    await c.execute("INSERT INTO hostinger_social_files (id,task_id,name,mime,bytes) VALUES (?,?,?,?,'')", [fileId, t.id, u.name, u.mime]);
    await c.execute('INSERT INTO hostinger_social_file_store (file_id,storage_key,size) VALUES (?,?,?)', [fileId, key, u.size]);
    await c.execute('INSERT INTO hostinger_social_file_meta (file_id,kind,uploaded_by) VALUES (?,?,?)', [fileId, u.kind, a.id]);
    await c.execute("UPDATE hostinger_social_uploads SET status='complete', file_id=?, updated_at=UTC_TIMESTAMP(6) WHERE id = ?", [fileId, u.id]);
    if (u.kind === 'footage' && t.shoot_status === 'pending') await c.execute("UPDATE hostinger_social_task_extras SET shoot_status='shooting' WHERE task_id = ?", [t.id]);
    await socialEvent(c, a, t.id, u.kind === 'brief' ? 'reference_added' : u.kind === 'footage' ? 'footage_file_added' : 'work_file_added', u.name);
    // Last, so a failure before this point leaves the piece file for another attempt and a failure here rolls the rows back.
    await keepPart(u.id, key);
    return { id: fileId };
  }).then((result) => { if (result.rejected) refuse('social-file-invalid'); return result; });
}

/** Stops an upload and deletes what had arrived. */
export async function cancelSocialUpload(pool, token, input) {
  const { uploadId } = z.object({ uploadId: uuid }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await socialScope(c, token);
    const u = await ownUpload(c, a, uploadId);
    if (u.status === 'uploading') { await c.execute("UPDATE hostinger_social_uploads SET status='cancelled', updated_at=UTC_TIMESTAMP(6) WHERE id = ?", [u.id]); await removePart(u.id); }
    return { ok: true };
  });
}

/** Runs a statement on a table that may not be imported yet; a missing table answers with no rows. */
const quiet = async (c, sql, values) => { try { const [rows] = await c.execute(sql, values); return rows; } catch (error) { if (error?.code === 'ER_NO_SUCH_TABLE') return []; throw error; } };

/**
 * Removes a wrong file from a task for good, with its bytes on disk. Only the person who manages the task may do it,
 * never on a completed task, and never while a waiting post or the task's ad campaign still uses the file.
 */
export async function deleteSocialFile(pool, token, input) {
  const { id } = z.object({ id: uuid }).strict().parse(input);
  const done = await withTransaction(pool, async (c) => {
    const a = await socialScope(c, token);
    const [files] = await c.execute('SELECT id,task_id,name FROM hostinger_social_files WHERE id = ?', [id]);
    if (!files[0]) refuse('record-not-found');
    const t = await socialTask(c, a, files[0].task_id, true);
    if (!socialPermissions(a, t).manager) refuse('permission-denied');
    if (t.status === 'completed') refuse('social-transition-refused');
    const jobs = await quiet(c, "SELECT id,file_id FROM hostinger_social_publish_jobs WHERE task_id = ? AND status IN ('pending','sending','needs_check')", [t.id]);
    for (const job of jobs) {
      const extras = await quiet(c, 'SELECT extra_file_ids,thumbnail_file_id FROM hostinger_social_publish_options WHERE job_id = ?', [job.id]);
      if (job.file_id === id || extras.some((o) => o.thumbnail_file_id === id || String(o.extra_file_ids).includes(id))) refuse('social-file-in-use');
    }
    let campaign = null;
    try { campaign = await adCampaignOf(c, t.id); } catch (error) { if (error?.code !== 'ER_NO_SUCH_TABLE') throw error; }
    if (campaign && String(campaign.details ?? '').includes(id)) refuse('social-file-in-use');
    if(a.superAdmin)await archive(c,'file',files[0].name,id,t.id);
    const stored = await quiet(c, 'SELECT storage_key FROM hostinger_social_file_store WHERE file_id = ?', [id]);
    await quiet(c, 'DELETE FROM hostinger_social_file_store WHERE file_id = ?', [id]);
    await quiet(c, 'DELETE FROM hostinger_social_file_meta WHERE file_id = ?', [id]);
    await quiet(c, 'DELETE FROM hostinger_social_media_links WHERE file_id = ?', [id]);
    await c.execute('DELETE FROM hostinger_social_files WHERE id = ?', [id]);
    await socialEvent(c, a, t.id, 'file_deleted', files[0].name);
    return { key: a.superAdmin?null:stored[0]?.storage_key ?? null };
  });
  // The bytes go only after the database has let go of the file.
  if (done.key) await removeStored(done.key);
  return { ok: true };
}

/** Uploads nobody continued for a day are closed and their pieces deleted. Quiet until the tables are imported. */
export async function cleanSocialUploads(pool) {
  try {
    const [stale] = await pool.execute("SELECT id FROM hostinger_social_uploads WHERE status='uploading' AND updated_at < TIMESTAMPADD(HOUR,-24,UTC_TIMESTAMP(6)) LIMIT 50");
    for (const u of stale) {
      const [done] = await pool.execute("UPDATE hostinger_social_uploads SET status='expired' WHERE id = ? AND status='uploading'", [u.id]);
      if (done.affectedRows) await removePart(u.id);
    }
    return { expired: stale.length };
  } catch (error) {
    if (error?.code === 'ER_NO_SUCH_TABLE') return { expired: 0, tablesMissing: true };
    throw error;
  }
}

/** Where a file's bytes are: on private disk (large uploads) or in the database row (older small files). */
export async function socialFileSource(c, fileId, taskId = null) {
  const [rows] = await c.execute(`SELECT f.id,f.task_id,f.name,f.mime,s.storage_key,s.size FROM hostinger_social_files f LEFT JOIN hostinger_social_file_store s ON s.file_id=f.id WHERE f.id = ?${taskId ? ' AND f.task_id = ?' : ''}`, taskId ? [fileId, taskId] : [fileId]);
  const f = rows[0];
  if (!f) return null;
  if (f.storage_key) {
    const size = await storedSize(f.storage_key);
    return size === null ? null : { id: f.id, taskId: f.task_id, name: f.name, mime: f.mime, size, key: f.storage_key };
  }
  const [blobs] = await c.execute('SELECT bytes FROM hostinger_social_files WHERE id = ?', [fileId]);
  const bytes = Buffer.from(blobs[0].bytes);
  return { id: f.id, taskId: f.task_id, name: f.name, mime: f.mime, size: bytes.length, bytes };
}

/** The file as something a platform upload can send: a disk-backed Blob for stored files. */
export async function socialFileBlob(source) {
  return source.key ? storedBlob(source.key, source.mime) : new Blob([source.bytes], { type: source.mime });
}

/** A streamed HTTP reply for a file, honouring a Range header so long videos can be played and resumed. */
export function socialFileResponse(source, rangeHeader, { download = false } = {}) {
  const range = byteRange(rangeHeader, source.size);
  const headers = { 'content-type': source.mime, 'accept-ranges': 'bytes', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'content-disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(source.name)}` };
  if (range === false) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${source.size}`, 'cache-control': 'no-store' } });
  const start = range?.start ?? 0, end = range?.end ?? source.size - 1;
  const body = source.key ? storedStream(source.key, { start, end }) : source.bytes.subarray(start, end + 1);
  return new Response(source.size === 0 ? null : body, { status: range ? 206 : 200, headers: { ...headers, 'content-length': String(end - start + 1), ...(range ? { 'content-range': `bytes ${start}-${end}/${source.size}` } : {}) } });
}

/** A signed-in person opens a file of a task they may open. */
export async function openSocialFile(pool, token, fileId, rangeHeader, download) {
  const id = uuid.safeParse(fileId);
  if (!id.success) return null;
  const a = await socialScope(pool, token);
  const [rows] = await pool.execute('SELECT task_id FROM hostinger_social_files WHERE id = ?', [id.data]);
  if (!rows[0]) return null;
  await socialTask(pool, a, rows[0].task_id);
  const source = await socialFileSource(pool, id.data);
  return source ? socialFileResponse(source, rangeHeader, { download }) : null;
}
