/** Node-only: the requests sent to Facebook, Instagram and YouTube. No database access here.
 * Provider replies are reduced to a short category; raw provider text and tokens are never returned or logged. */

import { captionWithTags, defaultFormat, formatProblem } from './social-rules.mjs';

export const META_VERSION=/^v[0-9]{1,3}\.0$/.test(process.env.META_GRAPH_VERSION??'')?process.env.META_GRAPH_VERSION:'v21.0';
export const GRAPH = 'https://graph.facebook.com/'+META_VERSION;
const GRAPH_VIDEO = 'https://graph-video.facebook.com/'+META_VERSION;
const TIMEOUT_MS = 120000;

/** What each platform accepts from the files the desk stores. */
export const PLATFORM_MEDIA = {
  facebook: ['image/jpeg', 'image/png', 'video/mp4'],
  instagram: ['image/jpeg', 'video/mp4'],
  youtube: ['video/mp4'],
};

/**
 * category: auth | permission | rate-limit | media | refused | network.
 * posted: 'no' when the platform certainly did not publish, 'unknown' when the request may have gone through.
 */
export class PlatformError extends Error {
  constructor(category, posted = 'no', detail = '') {
    super(`social-platform-${category}`);
    this.category = category;
    this.posted = posted;
    // The platform's own words, shortened and without anything that looks like a token; only the publishing log keeps them.
    this.detail = detail;
  }
}

/** A provider message made safe to keep: one line, long token-like runs removed, 300 characters at most. */
export const safeDetail = (text) => (typeof text === 'string' ? text.replace(/\s+/g, ' ').replace(/[A-Za-z0-9_\-.]{40,}/g, '…').trim().slice(0, 300) : '');

export function metaCategory(status, body) {
  const code = Number(body?.error?.code);
  if (code === 190 || status === 401) return 'auth';
  if ([4, 17, 32, 341, 613].includes(code) || status === 429) return 'rate-limit';
  if (code === 10 || (code >= 200 && code <= 299) || status === 403) return 'permission';
  if ([324, 352, 2207026, 9004, 9007, 36003].includes(code)) return 'media';
  return 'refused';
}

export function googleCategory(status, body) {
  const reason = body?.error?.errors?.[0]?.reason ?? '';
  if (status === 401 || body?.error === 'invalid_grant' || body?.error === 'invalid_client') return 'auth';
  if (status === 429 || /quota|rateLimit/i.test(reason)) return 'rate-limit';
  if (status === 403) return 'permission';
  return 'refused';
}

/** One request. `writes` marks the single call that makes a post public: if its outcome is lost, we cannot know. */
export async function platformCall(fetchImpl, url, init, categorise, writes = false) {
  let response;
  try {
    response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new PlatformError('network', writes ? 'unknown' : 'no');
  }
  let body = null;
  try { body = await response.json(); } catch { /* A reply without JSON is judged by its status alone. */ }
  if (!response.ok) {
    // A server-side failure on the publishing call may still have published.
    throw new PlatformError(categorise(response.status, body), writes && response.status >= 500 ? 'unknown' : 'no', safeDetail(body?.error?.error_user_msg || body?.error?.message));
  }
  if (!body || typeof body !== 'object') throw new PlatformError('refused', writes ? 'unknown' : 'no');
  return body;
}

const call = platformCall;

const form = (fields) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.append(name, value);
  return data;
};
/** A file is either a Blob (large files, backed by disk) or bytes in memory (small files). */
const blob = (file) => file.blob ?? new Blob([file.bytes], { type: file.mime });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ---- Large videos: sent in pieces, so no single request has to carry the whole file inside the time limit. ---- */

/** Videos above this size go out in pieces; smaller ones keep the single request. */
const LARGE_BYTES = 24 * 1024 * 1024;
/** One piece. YouTube needs a multiple of 256 KB. */
const PIECE_BYTES = 16 * 1024 * 1024;
/** A Reel goes to Facebook's upload host in one request, so it gets longer than the usual time limit. */
const REEL_UPLOAD_MS = 15 * 60000;

/** One request of a piece-by-piece upload: returns the raw reply; only a lost connection is judged here. */
async function piece(fetchImpl, url, init, last = false) {
  try { return await fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }); }
  catch { throw new PlatformError('network', last ? 'unknown' : 'no'); }
}
const replyJson = async (response) => { try { return await response.json(); } catch { return null; } };

/** YouTube resumable upload: open a session with the video's details, then send the file piece by piece. */
async function youtubeResumable(f, token, metadata, media, pieceBytes) {
  const opened = await piece(f, 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': 'video/mp4', 'x-upload-content-length': String(media.size) }, body: JSON.stringify(metadata) });
  if (!opened.ok) throw new PlatformError(googleCategory(opened.status, await replyJson(opened)));
  const session = opened.headers.get('location') ?? '';
  // The session address carries the upload's authority, so it is only ever followed back to Google.
  if (!session.startsWith('https://www.googleapis.com/')) throw new PlatformError('refused');
  let offset = 0;
  for (let rounds = 0; offset < media.size; rounds += 1) {
    if (rounds > 20000) throw new PlatformError('refused');
    const end = Math.min(offset + pieceBytes, media.size);
    const last = end === media.size;
    const response = await piece(f, session, { method: 'PUT', headers: { 'content-range': `bytes ${offset}-${end - 1}/${media.size}` }, body: media.slice(offset, end) }, last);
    if (response.status === 308) {
      // "Resume incomplete": Google says how much it holds; the next piece starts right after it.
      const held = /^bytes=0-(\d+)$/.exec(response.headers.get('range') ?? '');
      const next = held ? Number(held[1]) + 1 : 0;
      if (next <= offset) throw new PlatformError('refused');
      offset = next;
      continue;
    }
    const body = await replyJson(response);
    if (!response.ok) throw new PlatformError(googleCategory(response.status, body), last && response.status >= 500 ? 'unknown' : 'no');
    if (typeof body?.id !== 'string') throw new PlatformError('refused', 'unknown');
    return body;
  }
  // Every piece was accepted but Google never confirmed the video.
  throw new PlatformError('refused', 'unknown');
}

/** Facebook resumable video upload: start, transfer the pieces Facebook asks for, then finish with the caption. */
async function facebookResumable(f, page, credentials, media, caption, thumbnail, onStage) {
  const endpoint = `${GRAPH_VIDEO}/${page}/videos`;
  const started = await call(f, endpoint, { method: 'POST', body: form({ access_token: credentials.accessToken, upload_phase: 'start', file_size: String(media.size) }) }, metaCategory);
  const session = started.upload_session_id, videoId = started.video_id;
  if (typeof session !== 'string' || typeof videoId !== 'string') throw new PlatformError('refused');
  let start = Number(started.start_offset), end = Number(started.end_offset);
  for (let rounds = 0; start < end; rounds += 1) {
    if (rounds > 20000 || !Number.isInteger(start) || !Number.isInteger(end) || end > media.size) throw new PlatformError('refused');
    const next = await call(f, endpoint, { method: 'POST', body: form({ access_token: credentials.accessToken, upload_phase: 'transfer', upload_session_id: session, start_offset: String(start), video_file_chunk: media.slice(start, end) }) }, metaCategory);
    const nextStart = Number(next.start_offset), nextEnd = Number(next.end_offset);
    if (!(nextStart > start) && nextStart !== nextEnd) throw new PlatformError('refused');
    start = nextStart; end = nextEnd;
  }
  if (!Number.isInteger(start) || start !== media.size) throw new PlatformError('refused');
  await onStage('processing');
  const finished = await call(f, endpoint, { method: 'POST', body: form({ access_token: credentials.accessToken, upload_phase: 'finish', upload_session_id: session, description: caption, ...(thumbnail ? { thumb: blob(thumbnail.file) } : {}) }) }, metaCategory, true);
  if (finished.success !== true) throw new PlatformError('refused', 'unknown');
  return { externalId: videoId, url: `https://www.facebook.com/${page}/videos/${encodeURIComponent(videoId)}` };
}

/** Facebook Reel: open an upload, send the video to Facebook's upload host, then publish it with its caption. */
async function facebookReel(f, page, credentials, media, caption, onStage, story = false) {
  const endpoint = `${GRAPH}/${page}/${story ? "video_stories" : "video_reels"}`;
  const started = await call(f, endpoint, { method: 'POST', body: new URLSearchParams({ access_token: credentials.accessToken, upload_phase: 'start' }) }, metaCategory);
  const videoId = started.video_id, uploadUrl = started.upload_url;
  // The upload address is followed only to Facebook's own upload host.
  if (typeof videoId !== 'string' || typeof uploadUrl !== 'string' || !uploadUrl.startsWith('https://rupload.facebook.com/')) throw new PlatformError('refused');
  let sent;
  try { sent = await f(uploadUrl, { method: 'POST', headers: { authorization: `OAuth ${credentials.accessToken}`, offset: '0', file_size: String(media.size) }, body: media, signal: AbortSignal.timeout(REEL_UPLOAD_MS) }); }
  catch { throw new PlatformError('network'); }
  const reply = await replyJson(sent);
  if (!sent.ok) throw new PlatformError(metaCategory(sent.status, reply));
  if (reply?.success !== true) throw new PlatformError('refused');
  await onStage('processing');
  const finished = await call(f, endpoint, { method: 'POST', body: new URLSearchParams({ access_token: credentials.accessToken, upload_phase: 'finish', video_id: videoId, ...(story ? {} : {video_state: 'PUBLISHED', description: caption}) }) }, metaCategory, true);
  if (finished.success !== true) throw new PlatformError('refused', 'unknown');
  if (story) return {externalId:String(finished.post_id ?? videoId),url:null};
  return { externalId: videoId, url: `https://www.facebook.com/reel/${encodeURIComponent(videoId)}` };
}

async function publishFacebook({ fetch: f, credentials, file, caption, format, onStage, extras = [], thumbnail = null, largeBytes = LARGE_BYTES }) {
  const page = encodeURIComponent(credentials.accountId);
  if (format === 'text') {
    const post = await call(f, `${GRAPH}/${page}/feed`, { method: 'POST', body: new URLSearchParams({ access_token: credentials.accessToken, message: caption }) }, metaCategory, true);
    if (typeof post.id !== 'string') throw new PlatformError('refused', 'unknown');
    return { externalId: post.id, url: `https://www.facebook.com/${encodeURIComponent(post.id)}` };
  }
  if (format === 'story') {
    if (file.mime === 'video/mp4') return facebookReel(f,page,credentials,blob(file),'',onStage,true);
    const photo = await call(f,`${GRAPH}/${page}/photos`,{method:'POST',body:form({access_token:credentials.accessToken,published:'false',source:blob(file)})},metaCategory);
    if (!photo.id) throw new PlatformError('refused');
    const story = await call(f,`${GRAPH}/${page}/photo_stories`,{method:'POST',body:new URLSearchParams({access_token:credentials.accessToken,photo_id:photo.id})},metaCategory,true);
    if (!story.post_id) throw new PlatformError('refused','unknown');
    return {externalId:String(story.post_id),url:null};
  }
  if (format === 'reel') return facebookReel(f, page, credentials, blob(file), caption, onStage);
  if (extras.length) {
    // Several photos in one post: each is uploaded unpublished, then one feed post attaches them all.
    const ids = [];
    for (const item of [file, ...extras.map((extra) => extra.file)]) {
      const photo = await call(f, `${GRAPH}/${page}/photos`, { method: 'POST', body: form({ access_token: credentials.accessToken, published: 'false', source: blob(item) }) }, metaCategory);
      if (typeof photo.id !== 'string') throw new PlatformError('refused');
      ids.push(photo.id);
    }
    const post = await call(f, `${GRAPH}/${page}/feed`, { method: 'POST', body: new URLSearchParams({ access_token: credentials.accessToken, message: caption, attached_media: JSON.stringify(ids.map((id) => ({ media_fbid: id }))) }) }, metaCategory, true);
    if (typeof post.id !== 'string') throw new PlatformError('refused', 'unknown');
    return { externalId: post.id, url: `https://www.facebook.com/${encodeURIComponent(post.id)}` };
  }
  if (file.mime === 'video/mp4') {
    if (blob(file).size > largeBytes) return facebookResumable(f, page, credentials, blob(file), caption, thumbnail, onStage);
    const body = await call(f, `${GRAPH_VIDEO}/${page}/videos`, { method: 'POST', body: form({ access_token: credentials.accessToken, description: caption, source: blob(file), ...(thumbnail ? { thumb: blob(thumbnail.file) } : {}) }) }, metaCategory, true);
    if (typeof body.id !== 'string') throw new PlatformError('refused', 'unknown');
    return { externalId: body.id, url: `https://www.facebook.com/${page}/videos/${encodeURIComponent(body.id)}` };
  }
  const body = await call(f, `${GRAPH}/${page}/photos`, { method: 'POST', body: form({ access_token: credentials.accessToken, caption, source: blob(file) }) }, metaCategory, true);
  const id = typeof body.post_id === 'string' ? body.post_id : body.id;
  if (typeof id !== 'string') throw new PlatformError('refused', 'unknown');
  return { externalId: id, url: `https://www.facebook.com/${encodeURIComponent(id)}` };
}

/** Instagram fetches the media itself; using a container before it finishes is refused. */
async function instagramReady(f, id, token, pollMs, polls) {
  for (let attempt = 0; ; attempt += 1) {
    const state = await call(f, `${GRAPH}/${encodeURIComponent(id)}?${new URLSearchParams({ fields: 'status_code', access_token: token })}`, { method: 'GET' }, metaCategory);
    if (state.status_code === 'FINISHED') return;
    if (state.status_code === 'ERROR' || state.status_code === 'EXPIRED') throw new PlatformError('media');
    if (attempt + 1 >= polls) throw new PlatformError('media');
    await wait(pollMs);
  }
}

async function instagramContainer(f, user, fields) {
  const container = await call(f, `${GRAPH}/${user}/media`, { method: 'POST', body: new URLSearchParams(fields) }, metaCategory);
  if (typeof container.id !== 'string') throw new PlatformError('refused');
  return container.id;
}

async function publishInstagram({ fetch: f, format, credentials, file, caption, mediaUrl, onStage, extras = [], thumbnail = null, pollMs = 5000, polls = 24 }) {
  if (!mediaUrl) throw new PlatformError('media');
  const user = encodeURIComponent(credentials.accountId);
  const token = credentials.accessToken;
  const video = file.mime === 'video/mp4';
  let containerId;
  if (format === 'story') containerId = await instagramContainer(f,user,{access_token:token,media_type:'STORIES',...(video?{video_url:mediaUrl}:{image_url:mediaUrl})});
  else if (extras.length) {
    // A carousel: one container per file, then a parent container that lists them in order.
    const children = [];
    for (const item of [{ file, mediaUrl }, ...extras]) {
      if (!item.mediaUrl) throw new PlatformError('media');
      const clip = item.file.mime === 'video/mp4';
      const child = await instagramContainer(f, user, { access_token: token, is_carousel_item: 'true', ...(clip ? { media_type: 'VIDEO', video_url: item.mediaUrl } : { image_url: item.mediaUrl }) });
      if (clip) await instagramReady(f, child, token, pollMs, polls);
      children.push(child);
    }
    containerId = await instagramContainer(f, user, { access_token: token, caption, media_type: 'CAROUSEL', children: children.join(',') });
  } else {
    containerId = await instagramContainer(f, user, { access_token: token, caption, ...(video ? { media_type: 'REELS', video_url: mediaUrl, ...(thumbnail?.mediaUrl ? { cover_url: thumbnail.mediaUrl } : {}) } : { image_url: mediaUrl }) });
  }
  const container = { id: containerId };
  // Instagram now fetches and prepares the media itself.
  await onStage('processing');
  await instagramReady(f, container.id, token, pollMs, polls);
  const published = await call(f, `${GRAPH}/${user}/media_publish`, { method: 'POST', body: new URLSearchParams({ access_token: token, creation_id: container.id }) }, metaCategory, true);
  if (typeof published.id !== 'string') throw new PlatformError('refused', 'unknown');
  let url = null;
  try {
    const media = await call(f, `${GRAPH}/${encodeURIComponent(published.id)}?${new URLSearchParams({ fields: 'permalink', access_token: token })}`, { method: 'GET' }, metaCategory);
    if (typeof media.permalink === 'string' && media.permalink.startsWith('https://')) url = media.permalink;
  } catch { /* The post is public; only its link could not be read. */ }
  return { externalId: published.id, url };
}

export async function googleAccessToken(f, credentials) {
  if (!credentials.refreshToken) return credentials.accessToken;
  if (!credentials.clientId || !credentials.clientSecret) throw new PlatformError('auth');
  const body = await call(f, 'https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ client_id: credentials.clientId, client_secret: credentials.clientSecret, refresh_token: credentials.refreshToken, grant_type: 'refresh_token' }) }, googleCategory);
  if (typeof body.access_token !== 'string') throw new PlatformError('auth');
  return body.access_token;
}

async function publishYouTube({ fetch: f, youtube = {}, credentials, file, caption, title, format, visibility = 'public', tags = [], thumbnail = null, largeBytes = LARGE_BYTES, pieceBytes = PIECE_BYTES }) {
  const token = await googleAccessToken(f, credentials);
  const boundary = `crm-${crypto.randomUUID()}`;
  // YouTube itself decides what is a Short (from the video's shape and length); the marker in the description only states the intent.
  const description = format === 'short' && !/#shorts\b/i.test(`${title} ${caption}`) ? [caption, '#Shorts'].filter(Boolean).join('\n\n') : caption;
  const metadata = { snippet: { ...(youtube.category ? { categoryId:youtube.category } : {}), title: title.slice(0, 100), description, ...(tags.length ? { tags } : {}) }, status: { privacyStatus: ['public', 'unlisted', 'private'].includes(visibility) ? visibility : 'public', selfDeclaredMadeForKids: youtube.kids === true } };
  const media = blob(file);
  let video;
  if (media.size > largeBytes) video = await youtubeResumable(f, token, metadata, media, pieceBytes);
  else {
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: video/mp4\r\n\r\n`,
      media,
      `\r\n--${boundary}--\r\n`,
    ]);
    video = await call(f, 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': `multipart/related; boundary=${boundary}` }, body }, googleCategory, true);
  }
  if (typeof video.id !== 'string') throw new PlatformError('refused', 'unknown');
  const result = { externalId: video.id, url: `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}` };
  if (youtube.playlist) {
    try {
      await call(f,'https://www.googleapis.com/youtube/v3/playlistItems?part=snippet',{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({snippet:{playlistId:youtube.playlist,resourceId:{kind:'youtube#video',videoId:video.id}}})},googleCategory);
    } catch { result.playlistFailed = true; }
  }
  if (!thumbnail) return result;
  // The video is already public; a refused thumbnail (YouTube allows it only on verified channels) is reported, not treated as a failed post.
  try {
    await call(f, `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?${new URLSearchParams({ videoId: video.id, uploadType: 'media' })}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': thumbnail.file.mime }, body: blob(thumbnail.file) }, googleCategory);
    return result;
  } catch {
    return { ...result, thumbnailFailed: true };
  }
}

/**
 * Publishes one post in the chosen format: a file (none for a Facebook text post), optionally with more files (carousel),
 * a video thumbnail, tags and, on YouTube, who can see it. Without a format the files decide it.
 * extras and thumbnail are { file, mediaUrl }. Resolves to { externalId, url, thumbnailFailed? } or throws PlatformError.
 */
export async function publishToPlatform(platform, input) {
  const extras = input.extras ?? [];
  const thumbnail = input.thumbnail ?? null;
  const tags = input.tags ?? [];
  const mimes = input.file ? [input.file.mime, ...extras.map((extra) => extra.file.mime)] : [];
  const format = input.format ?? defaultFormat(platform, mimes);
  if (input.file && !PLATFORM_MEDIA[platform]?.includes(input.file.mime)) throw new PlatformError('media');
  const caption = captionWithTags(platform, input.caption, tags);
  if (formatProblem(platform, format, mimes, thumbnail?.file.mime ?? null, caption)) throw new PlatformError('media');
  // Told when the file has left this server and the platform is preparing it; a failure to note it never stops the post.
  const onStage = async (stage) => { try { await input.onStage?.(stage); } catch { /* The status line is best effort. */ } };
  const post = { ...input, extras, thumbnail, tags, caption, format, onStage };
  if (platform === 'facebook') return publishFacebook(post);
  if (platform === 'instagram') return publishInstagram(post);
  return publishYouTube(post);
}

/** Read-only check that the saved settings reach the named account. Resolves to its public name. */
export async function testPlatformConnection(platform, { fetch: f, credentials }) {
  if (platform === 'youtube') {
    const token = await googleAccessToken(f, credentials);
    const body = await call(f, 'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { method: 'GET', headers: { authorization: `Bearer ${token}` } }, googleCategory);
    const channel = Array.isArray(body.items) ? body.items[0] : null;
    if (!channel || (credentials.accountId && channel.id !== credentials.accountId)) throw new PlatformError('permission');
    return { name: String(channel.snippet?.title ?? '').slice(0, 200) };
  }
  const fields = platform === 'instagram' ? 'username' : 'name';
  const body = await call(f, `${GRAPH}/${encodeURIComponent(credentials.accountId)}?${new URLSearchParams({ fields, access_token: credentials.accessToken })}`, { method: 'GET' }, metaCategory);
  const name = body[fields];
  if (typeof name !== 'string') throw new PlatformError('permission');
  return { name: name.slice(0, 200) };
}

const count = (value) => {
  const n = Number(value);
  return value === null || value === undefined || value === '' || !Number.isFinite(n) ? null : Math.trunc(n);
};
/** Insight values arrive as a list of { name, values: [{ value }] }; anything else reads as "not available". */
function insight(body, name) {
  const row = Array.isArray(body?.data) ? body.data.find((item) => item?.name === name) : null;
  return count(row?.values?.[0]?.value ?? row?.total_value?.value);
}
async function optional(run) {
  try { return await run(); } catch (error) { if (error instanceof PlatformError && error.category !== 'auth') return null; throw error; }
}

/** Read-only figures of one published post. A figure the platform does not give stays null, never zero. */
export async function fetchPostStats(platform, { fetch: f, credentials, externalId }) {
  const id = encodeURIComponent(externalId);
  if (platform === 'youtube') {
    const token = await googleAccessToken(f, credentials);
    const body = await call(f, `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${id}`, { method: 'GET', headers: { authorization: `Bearer ${token}` } }, googleCategory);
    const s = Array.isArray(body.items) ? body.items[0]?.statistics : null;
    if (!s) throw new PlatformError('refused');
    return { views: count(s.viewCount), likes: count(s.likeCount), comments: count(s.commentCount), shares: null, reach: null };
  }
  const token = credentials.accessToken;
  if (platform === 'instagram') {
    const body = await call(f, `${GRAPH}/${id}?${new URLSearchParams({ fields: 'like_count,comments_count', access_token: token })}`, { method: 'GET' }, metaCategory);
    const extra = await optional(() => call(f, `${GRAPH}/${id}/insights?${new URLSearchParams({ metric: 'reach,views,shares', access_token: token })}`, { method: 'GET' }, metaCategory));
    return { views: insight(extra, 'views'), likes: count(body.like_count), comments: count(body.comments_count), shares: insight(extra, 'shares'), reach: insight(extra, 'reach') };
  }
  const body = await call(f, `${GRAPH}/${id}?${new URLSearchParams({ fields: 'shares,likes.summary(true),comments.summary(true)', access_token: token })}`, { method: 'GET' }, metaCategory);
  const extra = await optional(() => call(f, `${GRAPH}/${id}/insights?${new URLSearchParams({ metric: 'post_impressions,post_impressions_unique', access_token: token })}`, { method: 'GET' }, metaCategory));
  return { views: insight(extra, 'post_impressions'), likes: count(body.likes?.summary?.total_count), comments: count(body.comments?.summary?.total_count), shares: count(body.shares?.count), reach: insight(extra, 'post_impressions_unique') };
}

/** Read-only figures of the connected account itself: followers, total views where the platform gives them, and posts. */
export async function fetchAccountStats(platform, { fetch: f, credentials }) {
  if (platform === 'youtube') {
    const token = await googleAccessToken(f, credentials);
    const body = await call(f, 'https://www.googleapis.com/youtube/v3/channels?part=statistics&mine=true', { method: 'GET', headers: { authorization: `Bearer ${token}` } }, googleCategory);
    const s = Array.isArray(body.items) ? body.items[0]?.statistics : null;
    if (!s) throw new PlatformError('permission');
    return { followers: count(s.subscriberCount), views: count(s.viewCount), posts: count(s.videoCount) };
  }
  const fields = platform === 'instagram' ? 'followers_count,media_count' : 'followers_count,fan_count';
  const body = await call(f, `${GRAPH}/${encodeURIComponent(credentials.accountId)}?${new URLSearchParams({ fields, access_token: credentials.accessToken })}`, { method: 'GET' }, metaCategory);
  return { followers: count(body.followers_count ?? body.fan_count), views: null, posts: count(body.media_count) };
}

/** How far back the account's own posts are listed, so content published outside the CRM keeps its history. */
const HISTORY_LIMIT = { youtube: 500, facebook: 100, instagram: 100 };
/** Facebook and Instagram give reach and views one post at a time; only the newest posts are asked, older ones keep the figures already read. */
const INSIGHT_LIMIT = 50;
const shortText = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 200) : '');
const isoOrNull = (value) => {
  const date = new Date(typeof value === 'string' ? value : NaN);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};
const items = (list) => (Array.isArray(list) ? list.filter((item) => item && typeof item.id === 'string') : []);
const picture = (value) => (typeof value === 'string' && value.startsWith('https://') && value.length <= 1000 ? value : null);
const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
/** "PT1H2M3S" as seconds; anything else (a live stream that has not ended, for example) reads as "not available". */
export function isoDurationSeconds(value) {
  const m = typeof value === 'string' ? /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value) : null;
  if (!m || (!m[1] && !m[2] && !m[3])) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

async function youtubePosts(f, credentials, limit) {
  const token = await googleAccessToken(f, credentials);
  const get = (url) => call(f, url, { method: 'GET', headers: { authorization: `Bearer ${token}` } }, googleCategory);
  const channel = await get('https://www.googleapis.com/youtube/v3/channels?part=contentDetails&mine=true');
  const uploads = Array.isArray(channel.items) ? channel.items[0]?.contentDetails?.relatedPlaylists?.uploads : null;
  if (typeof uploads !== 'string') throw new PlatformError('permission');
  const playlist = async (playlistId, max) => {
    const found = [];
    for (let page = '', n = 0; n < 40 && found.length < max; n += 1) {
      const list = await get(`https://www.googleapis.com/youtube/v3/playlistItems?${new URLSearchParams({ part: 'contentDetails', playlistId, maxResults: String(Math.min(50, max - found.length)), ...(page ? { pageToken: page } : {}) })}`);
      found.push(...(Array.isArray(list.items) ? list.items : []).map((item) => item?.contentDetails?.videoId).filter((id) => typeof id === 'string'));
      page = typeof list.nextPageToken === 'string' ? list.nextPageToken : '';
      if (!page) break;
    }
    return found;
  };
  const ids = await playlist(uploads, limit);
  if (!ids.length) return [];
  const videos = [];
  for (const part of chunks(ids, 50)) videos.push(...items((await get(`https://www.googleapis.com/youtube/v3/videos?${new URLSearchParams({ part: 'snippet,contentDetails,statistics', id: part.join(',') })}`)).items));
  // Shares only come from YouTube Analytics; when that is refused the figure stays empty.
  const shares = new Map();
  for (const part of chunks(ids, 50)) {
    const report = await optional(() => get(`https://youtubeanalytics.googleapis.com/v2/reports?${new URLSearchParams({ ids: 'channel==MINE', startDate: '2005-01-01', endDate: new Date().toISOString().slice(0, 10), metrics: 'views,shares', dimensions: 'video', filters: `video==${part.join(',')}`, sort: '-views', maxResults: '200' })}`));
    for (const row of Array.isArray(report?.rows) ? report.rows : []) if (Array.isArray(row)) shares.set(row[0], count(row[2]));
  }
  // The channel's own Shorts list says which uploads are Shorts; when it cannot be read, a video of a minute or less counts as one.
  const shortList = uploads.startsWith('UU') ? await optional(() => playlist(`UUSH${uploads.slice(2)}`, 1000)) : null;
  const shorts = shortList ? new Set(shortList) : null;
  return videos.map((v) => {
    const durationSeconds = isoDurationSeconds(v.contentDetails?.duration);
    const short = shorts ? shorts.has(v.id) : durationSeconds !== null && durationSeconds <= 60;
    return {
      externalId: v.id, title: shortText(v.snippet?.title), url: `https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}`, publishedAt: isoOrNull(v.snippet?.publishedAt),
      views: count(v.statistics?.viewCount), likes: count(v.statistics?.likeCount), comments: count(v.statistics?.commentCount), shares: shares.get(v.id) ?? null, reach: null,
      thumbnail: picture(v.snippet?.thumbnails?.medium?.url ?? v.snippet?.thumbnails?.default?.url), durationSeconds, kind: short ? 'short' : 'video',
    };
  });
}

const INSTAGRAM_KINDS = { IMAGE: 'image', CAROUSEL_ALBUM: 'carousel', VIDEO: 'video' };
const FACEBOOK_KINDS = { video: 'video', video_inline: 'video', video_autoplay: 'video', photo: 'image', album: 'multi_image' };

async function metaPosts(platform, f, credentials, limit) {
  const token = credentials.accessToken, account = encodeURIComponent(credentials.accountId), instagram = platform === 'instagram';
  const fields = instagram ? 'id,caption,permalink,timestamp,like_count,comments_count,media_type,media_product_type,thumbnail_url,media_url' : 'id,message,permalink_url,created_time,shares,likes.summary(true),comments.summary(true),full_picture,attachments{media_type}';
  const listed = [];
  let url = `${GRAPH}/${account}/${instagram ? 'media' : 'posts'}?${new URLSearchParams({ fields, limit: String(Math.min(50, limit)), access_token: token })}`;
  for (let page = 0; url && page < 10 && listed.length < limit; page += 1) {
    const body = await call(f, url, { method: 'GET' }, metaCategory);
    listed.push(...items(body.data));
    const next = body.paging?.next;
    url = typeof next === 'string' && next.startsWith(`${GRAPH}/`) ? next : null;
  }
  const mine = listed.slice(0, limit), metric = instagram ? 'reach,views,shares' : 'post_impressions,post_impressions_unique';
  const extras = new Map();
  for (const part of chunks(mine.slice(0, INSIGHT_LIMIT), 5)) {
    const read = await Promise.all(part.map((post) => optional(() => call(f, `${GRAPH}/${encodeURIComponent(post.id)}/insights?${new URLSearchParams({ metric, access_token: token })}`, { method: 'GET' }, metaCategory))));
    part.forEach((post, i) => extras.set(post.id, read[i]));
  }
  return mine.map((post) => {
    const extra = extras.get(post.id) ?? null;
    if (instagram) {
      const kind = post.media_product_type === 'REELS' ? 'reel' : (INSTAGRAM_KINDS[post.media_type] ?? 'post');
      return { externalId: post.id, title: shortText(post.caption), url: typeof post.permalink === 'string' ? post.permalink.slice(0, 500) : null, publishedAt: isoOrNull(post.timestamp), views: insight(extra, 'views'), likes: count(post.like_count), comments: count(post.comments_count), shares: insight(extra, 'shares'), reach: insight(extra, 'reach'), thumbnail: picture(post.thumbnail_url ?? (post.media_type === 'VIDEO' ? null : post.media_url)), durationSeconds: null, kind };
    }
    const attached = Array.isArray(post.attachments?.data) ? post.attachments.data[0]?.media_type : null;
    return { externalId: post.id, title: shortText(post.message), url: typeof post.permalink_url === 'string' ? post.permalink_url.slice(0, 500) : null, publishedAt: isoOrNull(post.created_time), views: insight(extra, 'post_impressions'), likes: count(post.likes?.summary?.total_count), comments: count(post.comments?.summary?.total_count), shares: count(post.shares?.count), reach: insight(extra, 'post_impressions_unique'), thumbnail: picture(post.full_picture), durationSeconds: null, kind: FACEBOOK_KINDS[attached] ?? 'post' };
  });
}

/** Read-only: the account's own posts with their lifetime figures, picture, length and kind, whether or not this CRM published them. A figure the platform does not give stays null. */
export async function fetchAccountPosts(platform, { fetch: f, credentials, limit = HISTORY_LIMIT[platform] ?? 100 }) {
  return platform === 'youtube' ? youtubePosts(f, credentials, limit) : metaPosts(platform, f, credentials, limit);
}

/* ---- Account connection (OAuth): the calls made while a Super Admin connects, renews or disconnects an account. ---- */

export const GOOGLE_SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.force-ssl', 'https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/yt-analytics.readonly'];
export const META_SCOPES = {
  facebook: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'pages_manage_engagement', 'pages_read_user_content', 'read_insights', 'business_management'],
  instagram: ['pages_show_list', 'pages_read_engagement', 'instagram_basic', 'instagram_content_publish', 'instagram_manage_comments', 'instagram_manage_insights', 'business_management'],
};

/** The provider page a Super Admin is sent to. `state` is a one-time value this server checks on return. */
export function authorizationUrl(platform, { clientId, redirectUri, state }) {
  if (platform === 'youtube') return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: GOOGLE_SCOPES.join(' '), access_type: 'offline', prompt: 'consent select_account', include_granted_scopes: 'false', state })}`;
  return `https://www.facebook.com/${META_VERSION}/dialog/oauth?${new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: [...META_SCOPES[platform],...(process.env.SOCIAL_WEBHOOK_SECRET?[platform==='facebook'?'pages_messaging':'instagram_manage_messages','pages_manage_metadata']:[])].join(','), auth_type: 'rerequest', state })}`;
}

const expiry = (seconds, now) => { const n = Number(seconds); return Number.isFinite(n) && n > 0 ? new Date(now.getTime() + n * 1000).toISOString() : null; };

/** Google: exchanges the returned code. The refresh token is what keeps the connection alive without a person. */
export async function googleExchangeCode(f, { clientId, clientSecret, code, redirectUri }, now = new Date()) {
  const body = await call(f, 'https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri, grant_type: 'authorization_code' }) }, googleCategory);
  if (typeof body.access_token !== 'string') throw new PlatformError('auth');
  return { accessToken: body.access_token, refreshToken: typeof body.refresh_token === 'string' ? body.refresh_token : null, expiresAt: expiry(body.expires_in, now) };
}

/** The YouTube channels the signed-in Google account manages. */
export async function googleChannels(f, accessToken) {
  const body = await call(f, 'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true&maxResults=50', { method: 'GET', headers: { authorization: `Bearer ${accessToken}` } }, googleCategory);
  return (Array.isArray(body.items) ? body.items : []).filter((item) => typeof item?.id === 'string').map((item) => ({ id: item.id, name: String(item.snippet?.title ?? item.id).slice(0, 200), detail: typeof item.snippet?.customUrl === 'string' ? item.snippet.customUrl.slice(0, 200) : '' }));
}

/** Meta: code -> short-lived user token -> long-lived user token (about 60 days). */
export async function metaExchangeCode(f, { clientId, clientSecret, code, redirectUri }, now = new Date()) {
  const short = await call(f, `${GRAPH}/oauth/access_token?${new URLSearchParams({ client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, code })}`, { method: 'GET' }, metaCategory);
  if (typeof short.access_token !== 'string') throw new PlatformError('auth');
  return metaLongLivedToken(f, { clientId, clientSecret, token: short.access_token }, now);
}

/** Meta: a fresh long-lived user token from one that is still valid. This is how the connection is renewed. */
export async function metaLongLivedToken(f, { clientId, clientSecret, token }, now = new Date()) {
  const body = await call(f, `${GRAPH}/oauth/access_token?${new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: clientId, client_secret: clientSecret, fb_exchange_token: token })}`, { method: 'GET' }, metaCategory);
  if (typeof body.access_token !== 'string') throw new PlatformError('auth');
  return { userToken: body.access_token, expiresAt: expiry(body.expires_in, now) };
}

/** The Facebook Pages the person may manage, each with its own Page token and its linked professional Instagram account, if any. */
export async function metaPages(f, userToken) {
  const pages = [];
  let url = `${GRAPH}/me/accounts?${new URLSearchParams({ fields: 'id,name,access_token,instagram_business_account{id,username}', limit: '100', access_token: userToken })}`;
  for (let page = 0; url && page < 5; page += 1) {
    const body = await call(f, url, { method: 'GET' }, metaCategory);
    for (const item of Array.isArray(body.data) ? body.data : []) {
      if (typeof item?.id !== 'string' || typeof item.access_token !== 'string') continue;
      const ig = item.instagram_business_account;
      pages.push({ id: item.id, name: String(item.name ?? item.id).slice(0, 200), accessToken: item.access_token, instagram: typeof ig?.id === 'string' ? { id: ig.id, username: String(ig.username ?? ig.id).slice(0, 200) } : null });
    }
    const next = body.paging?.next;
    url = typeof next === 'string' && next.startsWith(`${GRAPH}/`) ? next : null;
  }
  return pages;
}

/** Meta: the Page token that goes with a renewed user token. */
export async function metaPageToken(f, pageId, userToken) {
  const body = await call(f, `${GRAPH}/${encodeURIComponent(pageId)}?${new URLSearchParams({ fields: 'access_token', access_token: userToken })}`, { method: 'GET' }, metaCategory);
  if (typeof body.access_token !== 'string') throw new PlatformError('permission');
  return body.access_token;
}

/** Tells the provider to withdraw the access it gave. Best effort: disconnecting here never waits on the provider. */
export async function revokeAccess(platform, f, credentials) {
  try {
    if (platform === 'youtube') { const token = credentials.refreshToken || credentials.accessToken; if (token) await f('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token }), signal: AbortSignal.timeout(15000) }); }
    else if (credentials.userToken) await f(`${GRAPH}/me/permissions?${new URLSearchParams({ access_token: credentials.userToken })}`, { method: 'DELETE', signal: AbortSignal.timeout(15000) });
    return true;
  } catch { return false; }
}

