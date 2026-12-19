export function canTransition(task, action, permissions) {
 const { employee, manager, head } = permissions;
 // Publishing belongs to whoever may publish the task; without that flag it is the reviewing Manager.
 const publisher = permissions.publisher ?? manager;
 switch(action) {
 case 'start': return employee && ['assigned','revision_required'].includes(task.status);
 case 'submit': return employee && task.status === 'in_progress';
 case 'review': return manager && task.status === 'submitted';
 case 'revise': return (manager && task.status === 'under_review') || (head && task.status === 'head_review');
 case 'forward': return manager && task.status === 'under_review';
 case 'approve': return (manager && task.status === 'under_review') || (head && task.status === 'head_review');
 // Marketing and social media work can both be published; marketing may also close as an internal delivery straight after approval.
 case 'schedule': case 'publish': return publisher && ['approved','scheduled','published'].includes(task.status);
 case 'complete': return manager && (task.category === 'marketing' ? ['approved','published'].includes(task.status) : task.status === 'published');
 default: return false;
 }
}
/** One rule for every screen, report and reminder: the employee's work is done once it has its final approval.
 * Waiting to be scheduled, published or closed never makes a task late or unfinished. */
export const DONE_STATUSES = ['approved', 'scheduled', 'published', 'completed'];
export const workDone = (status) => DONE_STATUSES.includes(status);
/** Late = not approved yet and past its deadline. */
export const isOverdue = (task, now) => !workDone(task.status) && new Date(task.deadline).getTime() < new Date(now).getTime();
/** On time = approved by the deadline. Work approved before approval times were kept (none here) never counts. */
export const approvedOnTime = (task) => workDone(task.status) && Boolean(task.approved_at) && new Date(task.approved_at).getTime() <= new Date(task.deadline).getTime();
/** Units that count towards a target: what the employee handed in, once approved. Unapproved units count nothing. */
export const approvedUnits = (task) => (workDone(task.status) ? Math.max(0, Number(task.delivered ?? 0)) : 0);
export function performance(tasks) {
 if (!tasks.length) return { completion:0,onTime:0,quality:0,firstApproval:0,target:0,total:0 };
 const done=tasks.filter(t=>workDone(t.status));
 const completion=done.length/tasks.length*30;
 const onTime=done.filter(approvedOnTime).length/tasks.length*25;
 const rated=tasks.filter(t=>t.quality!=null);
 const quality=rated.length ? rated.reduce((s,t)=>s+Number(t.quality),0)/rated.length/5*25 : 0;
 const approved=tasks.filter(t=>t.approved_at);
 const firstApproval=approved.length ? approved.filter(t=>Number(t.revisions)===0 && Number(t.submissions)===1).length/approved.length*10 : 0;
 const target=Math.min(1,tasks.reduce((s,t)=>s+approvedUnits(t),0)/Math.max(1,tasks.reduce((s,t)=>s+Number(t.target),0)))*10;
 return Object.fromEntries(Object.entries({completion,onTime,quality,firstApproval,target,total:completion+onTime+quality+firstApproval+target}).map(([k,v])=>[k,Math.round(v*100)/100]));
}
/** The Super Admin switch for automatic posting, as stored in app_settings (JSON text or an object). */
export function publishingOn(raw) {
 if (raw == null) return false;
 try { const value = typeof raw === 'string' ? JSON.parse(raw) : raw; return value?.enabled === true; } catch { return false; }
}

/** Files a platform takes in one multi-file (carousel) post, and as the thumbnail of a video. */
export const CAROUSEL_MEDIA = { facebook: ['image/jpeg', 'image/png'], instagram: ['image/jpeg', 'video/mp4'], youtube: [] };
export const THUMBNAIL_MEDIA = { facebook: ['image/jpeg', 'image/png'], instagram: ['image/jpeg'], youtube: ['image/jpeg', 'image/png'] };
export const MAX_CAROUSEL_FILES = 10;
/** Why a post's extra files or thumbnail cannot be sent, or null. `mimes` lists the main file first. */
export function postOptionsProblem(platform, mimes, thumbnailMime) {
 if (mimes.length > 1) {
  if (mimes.length > MAX_CAROUSEL_FILES || mimes.some((mime) => !CAROUSEL_MEDIA[platform]?.includes(mime))) return 'social-carousel-unsupported';
  if (thumbnailMime) return 'social-thumbnail-unsupported';
 }
 if (thumbnailMime && (mimes[0] !== 'video/mp4' || !THUMBNAIL_MEDIA[platform]?.includes(thumbnailMime))) return 'social-thumbnail-unsupported';
 return null;
}
/** The kinds of post each platform takes. The first one that fits the chosen files is the default. */
export const POST_FORMATS = { youtube: ['video', 'short'], facebook: ['image', 'text', 'video', 'reel', 'multi_image', 'story'], instagram: ['image', 'reel', 'carousel', 'story'] };
export const VISIBILITIES = ['public', 'unlisted', 'private'];
const IMAGE_MEDIA = { facebook: ['image/jpeg', 'image/png'], instagram: ['image/jpeg'], youtube: [] };
/** The format a post has when none was chosen: what the files themselves say. */
export function defaultFormat(platform, mimes) {
 if (!mimes.length) return 'text';
 if (mimes.length > 1) return platform === 'instagram' ? 'carousel' : 'multi_image';
 if (mimes[0] === 'video/mp4') return platform === 'instagram' ? 'reel' : 'video';
 return 'image';
}
/** Why these files, thumbnail and caption cannot go out as this format on this platform, or null. `mimes` lists the main file first. */
export function formatProblem(platform, format, mimes, thumbnailMime, caption = '') {
 if (!POST_FORMATS[platform]?.includes(format)) return 'social-format-unsupported';
 if (format === 'story') return mimes.length === 1 && !thumbnailMime && !caption.trim() && (mimes[0] === 'video/mp4' || IMAGE_MEDIA[platform].includes(mimes[0])) ? null : 'social-format-files';
 if (format === 'text') return mimes.length || thumbnailMime ? 'social-format-files' : caption.trim() ? null : 'social-text-required';
 if (format === 'image') return mimes.length === 1 && IMAGE_MEDIA[platform].includes(mimes[0]) && !thumbnailMime ? null : 'social-format-files';
 if (format === 'multi_image' || format === 'carousel') return mimes.length < 2 ? 'social-format-files' : postOptionsProblem(platform, mimes, thumbnailMime);
 if (mimes.length !== 1 || mimes[0] !== 'video/mp4') return 'social-format-files';
 if (thumbnailMime && platform === 'facebook' && format === 'reel') return 'social-thumbnail-unsupported';
 return postOptionsProblem(platform, mimes, thumbnailMime);
}
/** YouTube decides what is a Short; this only refuses a video that clearly cannot be one. `shape` is null when it could not be read. */
export const SHORT_MAX_SECONDS = 180;
export function shortProblem(shape) {
 if (!shape) return null;
 if (shape.seconds > SHORT_MAX_SECONDS) return 'social-short-too-long';
 if (shape.width > shape.height) return 'social-short-not-vertical';
 return null;
}
/** The boxes directly inside an MP4 box, as { type, body }. */
const boxesIn = (buffer) => { const found = []; for (let at = 0; at + 8 <= buffer.length;) { const size = buffer.readUInt32BE(at); if (size < 8 || at + size > buffer.length) break; found.push({ type: buffer.subarray(at + 4, at + 8).toString('latin1'), body: buffer.subarray(at + 8, at + size) }); at += size; } return found; };
/** Length and picture size of an MP4, read from its header only; null when the header cannot be read. `blob` may be backed by a file on disk. */
export async function videoShape(blob) {
 try {
  const read = async (start, length) => Buffer.from(await blob.slice(start, start + length).arrayBuffer());
  let offset = 0, moov = null;
  for (let boxes = 0; offset + 8 <= blob.size && boxes < 200; boxes += 1) {
   const head = await read(offset, 16);
   let size = head.readUInt32BE(0);
   const type = head.subarray(4, 8).toString('latin1');
   let header = 8;
   if (size === 1) { size = Number(head.readBigUInt64BE(8)); header = 16; } else if (size === 0) size = blob.size - offset;
   if (size < header) return null;
   if (type === 'moov') { if (size > 16 * 1024 * 1024) return null; moov = await read(offset + header, size - header); break; }
   offset += size;
  }
  if (!moov) return null;
  const top = boxesIn(moov);
  const mvhd = top.find((box) => box.type === 'mvhd')?.body;
  if (!mvhd) return null;
  const wide = mvhd[0] === 1;
  const timescale = mvhd.readUInt32BE(wide ? 20 : 12);
  const duration = wide ? Number(mvhd.readBigUInt64BE(24)) : mvhd.readUInt32BE(16);
  if (!timescale) return null;
  for (const trak of top.filter((box) => box.type === 'trak')) {
   const tkhd = boxesIn(trak.body).find((box) => box.type === 'tkhd')?.body;
   if (!tkhd || tkhd.length < 44) continue;
   const width = tkhd.readUInt32BE(tkhd.length - 8) / 65536, height = tkhd.readUInt32BE(tkhd.length - 4) / 65536;
   if (!width || !height) continue;
   // Phone videos are often stored sideways with a quarter-turn in the matrix: the shown picture is then the other way round.
   const matrix = tkhd.length - 8 - 36;
   const turned = tkhd.readInt32BE(matrix) === 0 && tkhd.readInt32BE(matrix + 16) === 0;
   return { seconds: duration / timescale, width: turned ? height : width, height: turned ? width : height };
  }
  return null;
 } catch { return null; }
}
/** Tags as typed, without "#", extra spaces or repeats. */
export const cleanTags = (tags) => [...new Set(tags.map((tag) => tag.replace(/^#+/, '').trim().replace(/\s+/g, ' ')).filter(Boolean))];
/** YouTube takes tags as tags; Facebook and Instagram get them as hashtags after the caption. */
export function captionWithTags(platform, caption, tags) {
 if (platform === 'youtube' || !tags.length) return caption;
 const hashtags = tags.map((tag) => `#${tag.replace(/[^\p{L}\p{N}_]/gu, '')}`).filter((tag) => tag.length > 1).join(' ');
 return [caption, hashtags].filter(Boolean).join('\n\n');
}

/** Only people onboarded into the HRMS department linked to this module use it; the department is matched by ID, never by name. */
export const isSocialMember = ({ roles, active, departmentId, socialDepartmentId }) => Boolean(active) && Boolean(socialDepartmentId) && departmentId === socialDepartmentId && roles.some((r) => r === 'team_head' || r === 'team_member');
/** The department ID stored by "Set up Social Media team" (JSON text or an object), or null. */
export function linkedDepartmentId(raw) {
 if (raw == null) return null;
 try { const value = typeof raw === 'string' ? JSON.parse(raw) : raw; return typeof value?.id === 'string' && value.id ? value.id : null; } catch { return null; }
}
/** Everyone below `userId` in the HRMS reporting line (reporting head = manager_id), at any depth, never the person themself. */
export function reportingChain(people, userId) {
 const found = new Set(), queue = [userId];
 while (queue.length) {
  const current = queue.shift();
  for (const p of people) if (p.manager_id === current && p.id !== userId && !found.has(p.id)) { found.add(p.id); queue.push(p.id); }
 }
 return found;
}

/** A task waiting on another task may start once that one is approved or further along. */
export const blockerCleared = (status) => ['approved', 'scheduled', 'published', 'completed'].includes(status);
/** A task that needs a video shoot may start only after the Videographer hands over the raw footage. */
export const shootCleared = (task) => !task.needs_shoot || task.shoot_status === 'footage_uploaded';

const IST_MS = 5.5 * 3600000;
/** Start of the current day, week (Monday) or month in India time, as a UTC instant. */
export function periodStart(now, period) {
 const local = new Date(now.getTime() + IST_MS);
 const start = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
 if (period === 'weekly') start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
 if (period === 'monthly') start.setUTCDate(1);
 return new Date(start.getTime() - IST_MS);
}

/** The next time a repeating brief is due: strictly after `now`, keeping the original time of day. */
export function nextRecurringRun(from, frequency, now) {
 const next = new Date(from.getTime());
 for (;;) {
  if (frequency === 'daily') next.setUTCDate(next.getUTCDate() + 1);
  else if (frequency === 'weekly') next.setUTCDate(next.getUTCDate() + 7);
  else next.setUTCMonth(next.getUTCMonth() + 1);
  if (next.getTime() > now.getTime()) return next;
 }
}

/** A step marked "after the previous step" opens only when every earlier step is done. */
export function subtaskOpen(subtasks, id) {
 const ordered = subtasks.toSorted((a, b) => a.position - b.position);
 const index = ordered.findIndex((s) => s.id === id);
 if (index < 0) return false;
 return !ordered[index].after_previous || ordered.slice(0, index).every((s) => s.done_at);
}

/** Who assigns, reviews and tracks work: the Super Admin, the department's Head appointed in HRMS, or anyone whose HRMS
 * designation has other designations reporting to it. Job titles are never matched. */
export const isSocialManager = ({ superAdmin, head, leadsDesignations }) => Boolean(superAdmin || head || leadsDesignations);

/** File types the social workspace stores: images, PDF, MP4 and MOV (raw footage). */
export const SOCIAL_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'video/mp4', 'video/quicktime'];
/** Whether the first bytes of a file match the type it claims to be. */
export function validMagic(mime, head) {
 const b = Buffer.from(head);
 if (mime === 'application/pdf') return b.subarray(0, 5).toString() === '%PDF-';
 if (mime === 'video/mp4' || mime === 'video/quicktime') return b.subarray(4, 8).toString() === 'ftyp';
 if (mime === 'image/png') return b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
 if (mime === 'image/jpeg') return b[0] === 255 && b[1] === 216 && b[2] === 255;
 if (mime === 'image/webp') return b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP';
 return false;
}
const MB = 1024 * 1024;
export const DEFAULT_UPLOAD_LIMITS = { videoMb: 2048, imageMb: 50, documentMb: 50 };
const wholeBetween = (value, low, high, fallback) => { const n = Number(value); return Number.isInteger(n) && n >= low && n <= high ? n : fallback; };
/** The largest file the server owner allows at all (SOCIAL_UPLOAD_MAX_MB, default 20 GB) and the size of one upload
 * piece (SOCIAL_UPLOAD_CHUNK_MB, default 4 MB), both set on the hosting to suit its disk and request limits. */
export const uploadCeilingMb = (env) => wholeBetween(env?.SOCIAL_UPLOAD_MAX_MB, 1, 1024 * 1024, 20480);
export const uploadChunkBytes = (env) => wholeBetween(env?.SOCIAL_UPLOAD_CHUNK_MB, 1, 64, 4) * MB;
/** The Super Admin's limits per kind of file (app_settings JSON text or object), never above the server's ceiling. */
export function uploadLimits(raw, env) {
 let saved = {};
 try { saved = (typeof raw === 'string' ? JSON.parse(raw) : raw) ?? {}; } catch { saved = {}; }
 const ceiling = uploadCeilingMb(env);
 const pick = (key) => Math.min(ceiling, wholeBetween(saved[key], 1, Number.MAX_SAFE_INTEGER, DEFAULT_UPLOAD_LIMITS[key]));
 return { videoMb: pick('videoMb'), imageMb: pick('imageMb'), documentMb: pick('documentMb'), ceilingMb: ceiling };
}
/** The most bytes a file of this type may have. */
export const uploadLimitBytes = (mime, limits) => (mime.startsWith('video/') ? limits.videoMb : mime.startsWith('image/') ? limits.imageMb : limits.documentMb) * MB;
/** A "Range: bytes=a-b" request header as { start, end } (inclusive), null without one, or false when it cannot be served. */
export function byteRange(header, size) {
 if (!header) return null;
 const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
 if (!m || (m[1] === '' && m[2] === '')) return false;
 const start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]);
 const end = m[1] === '' || m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
 return start <= end && start < size ? { start, end } : false;
}

/** A task belongs to the month of its deadline, India time. `month` is 'YYYY-MM'; returns the month's first and next-first instants, or null. */
export function monthRange(month) {
 const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(month));
 if (!m) return null;
 return { start: new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1) - IST_MS), end: new Date(Date.UTC(Number(m[1]), Number(m[2]), 1) - IST_MS) };
}
/** The running month in India time, as 'YYYY-MM'. */
export const currentMonth = (now) => new Date(now.getTime() + IST_MS).toISOString().slice(0, 7);
/** The last second of a planned day ('YYYY-MM-DD') in India time, or null when it is not a real date. */
export function dayEnd(day) {
 if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day))) return null;
 const start = new Date(`${day}T00:00:00Z`);
 if (Number.isNaN(start.getTime()) || start.toISOString().slice(0, 10) !== day) return null;
 return new Date(start.getTime() + 24 * 3600000 - 1000 - IST_MS);
}
/** Where a task stands for the monthly progress report. The employee's part is done once the work is approved:
 * waiting to be scheduled or published never holds their progress back. */
export function progressStage(status) {
 if (workDone(status)) return 'completed';
 if (['submitted', 'under_review', 'head_review'].includes(status)) return 'under_review';
 if (['in_progress', 'revision_required'].includes(status)) return 'in_progress';
 return 'pending';
}
/** Plain counts for a set of tasks ({ status, deadline, seconds }): completed against assigned, nothing weighted.
 * Overdue = not completed and past its deadline; an overdue task is also counted in its own stage. */
export function monthlyProgress(tasks, now) {
 const count = (stage) => tasks.filter((t) => progressStage(t.status) === stage).length;
 const completed = count('completed');
 return {
  total: tasks.length, completed, inProgress: count('in_progress'), pending: count('pending'), underReview: count('under_review'),
  overdue: tasks.filter((t) => isOverdue(t, now)).length,
  percent: tasks.length ? Math.round(completed / tasks.length * 100) : 0,
  workedSeconds: tasks.reduce((sum, t) => sum + Number(t.seconds ?? 0), 0),
 };
}
const sumOf = (list, key) => list.reduce((total, t) => total + Math.max(0, Number(t[key] ?? 0)), 0);
/** The month's targets, counted from what already happened; nothing is typed in.
 * Work: each task's target units against the units actually handed in and approved (never the target itself).
 * Publishing: one post per task and platform, met only when that platform confirmed the post. A platform holds one
 * row per task, so a retry is never counted twice. tasks: { status, target, delivered, posts, published }. */
export function monthlyTargets(tasks) {
 const assigned = sumOf(tasks, 'target'), completed = tasks.reduce((total, t) => total + approvedUnits(t), 0);
 const posts = sumOf(tasks, 'posts'), published = Math.min(posts, sumOf(tasks, 'published'));
 return { work: { assigned, completed, remaining: Math.max(0, assigned - completed) }, publishing: { assigned: posts, published, remaining: posts - published } };
}
/** The kinds of work a task can be. A task saved before work types existed, or by a repeating brief, reads as 'other'. */
export const WORK_TYPES = ['video_shoot', 'video_editing', 'graphic_design', 'thumbnail', 'reels', 'youtube_video', 'marketing_creative', 'ad_campaign', 'other'];
