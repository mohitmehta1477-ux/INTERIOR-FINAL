/** Node-only: private file storage for large social media on the server's own disk.
 * Files live under HOSTINGER_MEDIA_DIR (default: "crm-private-media" in the account's home folder, outside the public
 * web folder) and are only ever reached through the CRM after a permission check or an expiring link.
 * Every path is built from an ID this server generated, never from a name a person typed. Files are written and read
 * as streams, so a large video is never held in memory. */
import { createReadStream, openAsBlob } from 'node:fs';
import { mkdir, open, rename, rm, stat, statfs } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const KEY = /^\d{4}\/\d{2}\/[0-9a-f-]{36}$/;
const safe = (value, pattern) => { if (typeof value !== 'string' || !pattern.test(value)) throw new Error('social-storage-refused'); return value; };

export const mediaRoot = (env = process.env) => env.HOSTINGER_MEDIA_DIR || join(homedir(), 'crm-private-media');
const partPath = (uploadId, env) => join(mediaRoot(env), 'uploads', `${safe(uploadId, ID)}.part`);
const filePath = (key, env) => join(mediaRoot(env), 'social', ...safe(key, KEY).split('/'));
/** Where a finished file is kept: year/month/id, so no folder grows without limit. */
export const storageKey = (fileId, now = new Date()) => `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${safe(fileId, ID)}`;

/** Free space on the disk that holds the media folder, or null when the host does not report it. */
export async function freeBytes(env = process.env) {
  try { await mkdir(mediaRoot(env), { recursive: true, mode: 0o700 }); const s = await statfs(mediaRoot(env)); return s.bavail * s.bsize; } catch { return null; }
}

/** Writes one piece of an upload at `offset`, straight from the request to the disk. Anything left from an earlier
 * failed attempt beyond `offset` is cut off first. Returns how many bytes were written; stops at `limit` + 1. */
export async function appendPart(uploadId, offset, body, limit, env = process.env) {
  await mkdir(join(mediaRoot(env), 'uploads'), { recursive: true, mode: 0o700 });
  const path = partPath(uploadId, env);
  const handle = await open(path, 'a+', 0o600);
  let written = 0;
  try {
    await handle.truncate(offset);
    const reader = body.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      written += value.byteLength;
      if (written > limit) { await reader.cancel(); break; }
      await handle.write(value, 0, value.byteLength, offset + written - value.byteLength);
    }
    if (written > limit) await handle.truncate(offset);
    await handle.sync();
  } catch (error) {
    try { await handle.truncate(offset); } catch { /* The next attempt truncates again. */ }
    throw error;
  } finally { await handle.close(); }
  return written;
}

export async function partSize(uploadId, env = process.env) {
  try { return (await stat(partPath(uploadId, env))).size; } catch { return 0; }
}

/** The first bytes of an upload, to check that the file really is the type it claims to be. */
export async function partHead(uploadId, length = 16, env = process.env) {
  const handle = await open(partPath(uploadId, env), 'r');
  try { const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, 0); return buffer.subarray(0, bytesRead); } finally { await handle.close(); }
}

export async function removePart(uploadId, env = process.env) { await rm(partPath(uploadId, env), { force: true }); }

/** Moves a completed upload to its permanent private place. */
export async function keepPart(uploadId, key, env = process.env) {
  const target = filePath(key, env);
  await mkdir(join(target, '..'), { recursive: true, mode: 0o700 });
  await rename(partPath(uploadId, env), target);
}

export async function removeStored(key, env = process.env) { await rm(filePath(key, env), { force: true }); }

export async function storedSize(key, env = process.env) {
  try { return (await stat(filePath(key, env))).size; } catch { return null; }
}

/** A web stream over a stored file, or over the byte range start..end (inclusive). */
export function storedStream(key, range, env = process.env) {
  return Readable.toWeb(createReadStream(filePath(key, env), range ? { start: range.start, end: range.end } : {}));
}

/** A Blob backed by the file on disk: sending it to a platform streams the file instead of loading it. */
export const storedBlob = (key, type, env = process.env) => openAsBlob(filePath(key, env), { type });
