import { describe, expect, it } from 'vitest';
import { PlatformError, publishToPlatform, testPlatformConnection } from '../../deploy/hostinger/mysql/social-platforms.mjs';
import { credentialsKeyReady, decryptCredentials, encryptCredentials } from '../../deploy/hostinger/mysql/social-credentials.mjs';
import { publishingOn } from '../../deploy/hostinger/mysql/social-rules.mjs';

type Call = { url: string; method: string; headers: Headers; body: unknown };
type Reply = { status?: number; json?: unknown } | Error;
/** A stand-in for the platforms: replies are given in order and every request is kept for inspection. */
function platform(replies: Reply[]) {
  const calls: Call[] = [];
  const fetch = async (url: string | URL, init: RequestInit = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', headers: new Headers(init.headers), body: init.body });
    const reply = replies.shift();
    if (!reply) throw new Error('unexpected request');
    if (reply instanceof Error) throw reply;
    return new Response(JSON.stringify(reply.json ?? {}), { status: reply.status ?? 200 });
  };
  return { fetch, calls };
}
const mp4 = { name: 'reel.mp4', mime: 'video/mp4', bytes: Buffer.from('0000ftypisom-video') };
const jpg = { name: 'post.jpg', mime: 'image/jpeg', bytes: Buffer.from([255, 216, 255, 1, 2]) };
const meta = { accountId: '1234', accessToken: 'synthetic-token', clientId: '', clientSecret: '', refreshToken: '' };
async function failure(run: Promise<unknown>) {
  try { await run; } catch (error) { if (error instanceof PlatformError) return { category: error.category, posted: error.posted }; throw error; }
  throw new Error('Expected the platform call to fail');
}

describe('requests sent to the social platforms', () => {
  it('uploads a Facebook photo with its caption and returns the post link', async () => {
    const p = platform([{ json: { id: '77', post_id: '1234_88' } }]);
    const result = await publishToPlatform('facebook', { fetch: p.fetch, credentials: meta, file: jpg, caption: 'New villa', title: 'Villa' });
    expect(result).toEqual({ externalId: '1234_88', url: 'https://www.facebook.com/1234_88' });
    expect(p.calls).toHaveLength(1);
    expect(p.calls[0]?.url).toBe('https://graph.facebook.com/v21.0/1234/photos');
    const body = p.calls[0]?.body;
    if (!(body instanceof FormData)) throw new Error('Expected a form upload');
    expect(body.get('caption')).toBe('New villa');
    expect(body.get('access_token')).toBe('synthetic-token');
    expect(body.get('source')).toBeInstanceOf(Blob);
  });

  it('uploads a Facebook video to the video host with the caption as its description', async () => {
    const p = platform([{ json: { id: '555' } }]);
    const result = await publishToPlatform('facebook', { fetch: p.fetch, credentials: meta, file: mp4, caption: 'Walkthrough', title: 'Tour' });
    expect(result.url).toBe('https://www.facebook.com/1234/videos/555');
    expect(p.calls[0]?.url).toBe('https://graph-video.facebook.com/v21.0/1234/videos');
    const body = p.calls[0]?.body;
    if (!(body instanceof FormData)) throw new Error('Expected a form upload');
    expect(body.get('description')).toBe('Walkthrough');
  });

  it('publishes an Instagram reel only after Instagram has finished fetching the media', async () => {
    const p = platform([{ json: { id: 'c1' } }, { json: { status_code: 'IN_PROGRESS' } }, { json: { status_code: 'FINISHED' } }, { json: { id: 'm1' } }, { json: { permalink: 'https://www.instagram.com/reel/abc/' } }]);
    const result = await publishToPlatform('instagram', { fetch: p.fetch, credentials: meta, file: mp4, caption: 'Reel', title: 'Reel', mediaUrl: 'https://crm.example.invalid/api/public/hostinger-social-media/t/media.mp4', pollMs: 1 });
    expect(result).toEqual({ externalId: 'm1', url: 'https://www.instagram.com/reel/abc/' });
    expect(p.calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual(['POST /v21.0/1234/media', 'GET /v21.0/c1', 'GET /v21.0/c1', 'POST /v21.0/1234/media_publish', 'GET /v21.0/m1']);
    const container = p.calls[0]?.body;
    if (!(container instanceof URLSearchParams)) throw new Error('Expected form fields');
    expect(Object.fromEntries(container)).toMatchObject({ media_type: 'REELS', video_url: 'https://crm.example.invalid/api/public/hostinger-social-media/t/media.mp4', caption: 'Reel' });
    const publish = p.calls[3]?.body;
    if (!(publish instanceof URLSearchParams)) throw new Error('Expected form fields');
    expect(publish.get('creation_id')).toBe('c1');
  });

  it('stops without publishing when Instagram cannot process the media', async () => {
    const p = platform([{ json: { id: 'c1' } }, { json: { status_code: 'ERROR' } }]);
    expect(await failure(publishToPlatform('instagram', { fetch: p.fetch, credentials: meta, file: jpg, caption: '', title: '', mediaUrl: 'https://crm.example.invalid/m.jpg', pollMs: 1 }))).toEqual({ category: 'media', posted: 'no' });
    expect(p.calls).toHaveLength(2);
  });

  it('refreshes the YouTube sign-in, then uploads the video with its title and description', async () => {
    const p = platform([{ json: { access_token: 'fresh-token' } }, { json: { id: 'vid9' } }]);
    const google = { accountId: 'UC1', accessToken: 'old-token', clientId: 'client', clientSecret: 'secret', refreshToken: 'refresh' };
    const result = await publishToPlatform('youtube', { fetch: p.fetch, credentials: google, file: mp4, caption: 'Site tour', title: 'Villa walkthrough' });
    expect(result).toEqual({ externalId: 'vid9', url: 'https://www.youtube.com/watch?v=vid9' });
    expect(p.calls[0]?.url).toBe('https://oauth2.googleapis.com/token');
    expect(p.calls[1]?.url).toBe('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=multipart&part=snippet,status');
    expect(p.calls[1]?.headers.get('authorization')).toBe('Bearer fresh-token');
    expect(p.calls[1]?.headers.get('content-type')).toMatch(/^multipart\/related; boundary=crm-/);
    const body = p.calls[1]?.body;
    if (!(body instanceof Blob)) throw new Error('Expected an upload body');
    const text = Buffer.from(await body.arrayBuffer()).toString('latin1');
    expect(text).toContain('"title":"Villa walkthrough"');
    expect(text).toContain('"description":"Site tour"');
    expect(text).toContain('0000ftypisom-video');
  });

  it('uses the saved YouTube access token when no refresh token was saved', async () => {
    const p = platform([{ json: { id: 'v1' } }]);
    await publishToPlatform('youtube', { fetch: p.fetch, credentials: { ...meta, accountId: 'UC1' }, file: mp4, caption: '', title: 'T' });
    expect(p.calls[0]?.headers.get('authorization')).toBe('Bearer synthetic-token');
  });

  it('posts an Instagram carousel: one container per file, then a parent that lists them, with tags as hashtags', async () => {
    const p = platform([{ json: { id: 'c1' } }, { json: { id: 'c2' } }, { json: { id: 'p1' } }, { json: { status_code: 'FINISHED' } }, { json: { id: 'm1' } }, { json: { permalink: 'https://www.instagram.com/p/car/' } }]);
    const result = await publishToPlatform('instagram', { fetch: p.fetch, credentials: meta, file: jpg, caption: 'Living room', title: '', mediaUrl: 'https://crm.example.invalid/a/media.jpg', extras: [{ file: jpg, mediaUrl: 'https://crm.example.invalid/b/media.jpg' }], tags: ['interior design', 'villa'], pollMs: 1 });
    expect(result).toEqual({ externalId: 'm1', url: 'https://www.instagram.com/p/car/' });
    expect(p.calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual(['POST /v21.0/1234/media', 'POST /v21.0/1234/media', 'POST /v21.0/1234/media', 'GET /v21.0/p1', 'POST /v21.0/1234/media_publish', 'GET /v21.0/m1']);
    const fields = p.calls.slice(0, 3).map((c) => (c.body instanceof URLSearchParams ? Object.fromEntries(c.body) : {}));
    expect(fields[0]).toMatchObject({ is_carousel_item: 'true', image_url: 'https://crm.example.invalid/a/media.jpg' });
    expect(fields[1]).toMatchObject({ is_carousel_item: 'true', image_url: 'https://crm.example.invalid/b/media.jpg' });
    expect(fields[2]).toMatchObject({ media_type: 'CAROUSEL', children: 'c1,c2', caption: 'Living room\n\n#interiordesign #villa' });
  });

  it('posts several Facebook photos as one post', async () => {
    const p = platform([{ json: { id: '11' } }, { json: { id: '12' } }, { json: { id: '1234_99' } }]);
    const result = await publishToPlatform('facebook', { fetch: p.fetch, credentials: meta, file: jpg, caption: 'Before and after', title: '', extras: [{ file: jpg, mediaUrl: null }] });
    expect(result).toEqual({ externalId: '1234_99', url: 'https://www.facebook.com/1234_99' });
    const first = p.calls[0]?.body;
    if (!(first instanceof FormData)) throw new Error('Expected a form upload');
    expect(first.get('published')).toBe('false');
    expect(p.calls[2]?.url).toBe('https://graph.facebook.com/v21.0/1234/feed');
    const post = p.calls[2]?.body;
    if (!(post instanceof URLSearchParams)) throw new Error('Expected form fields');
    expect(post.get('message')).toBe('Before and after');
    expect(post.get('attached_media')).toBe('[{"media_fbid":"11"},{"media_fbid":"12"}]');
  });

  it('sends YouTube tags and a thumbnail, and still reports the video as posted when the thumbnail is refused', async () => {
    const youtube = { ...meta, accountId: 'UC1' };
    const ok = platform([{ json: { id: 'v2' } }, { json: { items: [] } }]);
    const posted = await publishToPlatform('youtube', { fetch: ok.fetch, credentials: youtube, file: mp4, caption: 'Tour', title: 'Villa', tags: ['interior design', 'villa'], thumbnail: { file: jpg, mediaUrl: null } });
    expect(posted).toEqual({ externalId: 'v2', url: 'https://www.youtube.com/watch?v=v2' });
    const upload = ok.calls[0]?.body;
    if (!(upload instanceof Blob)) throw new Error('Expected an upload body');
    expect(Buffer.from(await upload.arrayBuffer()).toString('latin1')).toContain('"tags":["interior design","villa"]');
    expect(ok.calls[1]?.url).toBe('https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=v2&uploadType=media');
    expect(ok.calls[1]?.headers.get('content-type')).toBe('image/jpeg');
    const refused = platform([{ json: { id: 'v3' } }, { status: 403, json: { error: { errors: [{ reason: 'forbidden' }] } } }]);
    expect(await publishToPlatform('youtube', { fetch: refused.fetch, credentials: youtube, file: mp4, caption: '', title: 'T', thumbnail: { file: jpg, mediaUrl: null } })).toEqual({ externalId: 'v3', url: 'https://www.youtube.com/watch?v=v3', thumbnailFailed: true });
  });

  it('refuses a carousel or thumbnail the platform cannot take, without calling the platform', async () => {
    const p = platform([]);
    const extra = (file: typeof jpg) => [{ file, mediaUrl: 'https://x.invalid/b' }];
    expect(await failure(publishToPlatform('facebook', { fetch: p.fetch, credentials: meta, file: jpg, caption: '', title: '', extras: extra(mp4) }))).toEqual({ category: 'media', posted: 'no' });
    expect(await failure(publishToPlatform('youtube', { fetch: p.fetch, credentials: meta, file: mp4, caption: '', title: '', extras: extra(mp4) }))).toEqual({ category: 'media', posted: 'no' });
    expect(await failure(publishToPlatform('facebook', { fetch: p.fetch, credentials: meta, file: jpg, caption: '', title: '', thumbnail: { file: jpg, mediaUrl: null } }))).toEqual({ category: 'media', posted: 'no' });
    expect(p.calls).toHaveLength(0);
  });

  it('refuses a file type the platform cannot post, without calling the platform', async () => {
    const p = platform([]);
    const png = { name: 'a.png', mime: 'image/png', bytes: Buffer.from('x') };
    expect(await failure(publishToPlatform('instagram', { fetch: p.fetch, credentials: meta, file: png, caption: '', title: '', mediaUrl: 'https://x.invalid/a' }))).toEqual({ category: 'media', posted: 'no' });
    expect(await failure(publishToPlatform('youtube', { fetch: p.fetch, credentials: meta, file: jpg, caption: '', title: '' }))).toEqual({ category: 'media', posted: 'no' });
    expect(p.calls).toHaveLength(0);
  });

  it('names a clear refusal, and treats a lost or broken reply to the publishing call as "may have been posted"', async () => {
    const send = (reply: Reply) => failure(publishToPlatform('facebook', { fetch: platform([reply]).fetch, credentials: meta, file: jpg, caption: '', title: '' }));
    expect(await send({ status: 400, json: { error: { code: 190 } } })).toEqual({ category: 'auth', posted: 'no' });
    expect(await send({ status: 400, json: { error: { code: 200 } } })).toEqual({ category: 'permission', posted: 'no' });
    expect(await send({ status: 429, json: {} })).toEqual({ category: 'rate-limit', posted: 'no' });
    expect(await send({ status: 500, json: {} })).toEqual({ category: 'refused', posted: 'unknown' });
    expect(await send(new Error('socket hang up'))).toEqual({ category: 'network', posted: 'unknown' });
    const beforePublishing = platform([new Error('socket hang up')]);
    expect(await failure(publishToPlatform('instagram', { fetch: beforePublishing.fetch, credentials: meta, file: jpg, caption: '', title: '', mediaUrl: 'https://x.invalid/a.jpg' }))).toEqual({ category: 'network', posted: 'no' });
  });

  it('checks a connection with a read-only request and returns the account name', async () => {
    const page = platform([{ json: { name: 'Interior Home Expert' } }]);
    expect(await testPlatformConnection('facebook', { fetch: page.fetch, credentials: meta })).toEqual({ name: 'Interior Home Expert' });
    expect(page.calls[0]?.method).toBe('GET');
    const channel = platform([{ json: { items: [{ id: 'UC-other', snippet: { title: 'Someone else' } }] } }]);
    expect(await failure(testPlatformConnection('youtube', { fetch: channel.fetch, credentials: { ...meta, accountId: 'UC1' } }))).toEqual({ category: 'permission', posted: 'no' });
  });
});

describe('private API settings and the posting switch', () => {
  const env = { SOCIAL_CREDENTIALS_KEY: 'ab'.repeat(32) };
  it('reads back exactly what was sealed, and nothing with another key or an altered text', () => {
    const sealed = encryptCredentials({ accessToken: 'synthetic-token' }, env);
    expect(sealed).not.toContain('synthetic');
    expect(decryptCredentials(sealed, env)).toEqual({ accessToken: 'synthetic-token' });
    expect(() => decryptCredentials(sealed, { SOCIAL_CREDENTIALS_KEY: 'cd'.repeat(32) })).toThrow('social-credentials-unreadable');
    expect(() => decryptCredentials(`${sealed}AAAA`, env)).toThrow('social-credentials-unreadable');
    expect(() => encryptCredentials({}, { SOCIAL_CREDENTIALS_KEY: 'short' })).toThrow('social-encryption-required');
    expect(credentialsKeyReady(env)).toBe(true);
    expect(credentialsKeyReady({})).toBe(false);
  });
  it('keeps automatic posting off unless the saved switch says on', () => {
    expect(publishingOn(undefined)).toBe(false);
    expect(publishingOn('{"enabled":false}')).toBe(false);
    expect(publishingOn('not json')).toBe(false);
    expect(publishingOn('{"enabled":true}')).toBe(true);
    expect(publishingOn({ enabled: true })).toBe(true);
  });
});

type RawReply = { status?: number; json?: unknown; headers?: Record<string, string> } | Error;
/** Like `platform`, with reply headers and statuses such as 308, for uploads sent in pieces. */
function pieces(replies: RawReply[]) {
  const calls: Call[] = [];
  const fetch = async (url: string | URL, init: RequestInit = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', headers: new Headers(init.headers), body: init.body });
    const reply = replies.shift();
    if (!reply) throw new Error('unexpected request');
    if (reply instanceof Error) throw reply;
    return new Response(reply.json === undefined ? '' : JSON.stringify(reply.json), { status: reply.status ?? 200, headers: reply.headers ?? {} });
  };
  return { fetch, calls };
}
const size = (body: unknown) => (body instanceof Blob ? body.size : -1);
const big = { name: 'tour.mp4', mime: 'video/mp4', bytes: Buffer.alloc(25, 7) };
const session = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=synthetic';

describe('large videos sent in pieces', () => {
  it('sends a large YouTube video piece by piece, continuing from where Google says it is', async () => {
    const p = pieces([
      { headers: { location: session } },
      { status: 308, headers: { range: 'bytes=0-9' } },
      // Google kept only part of the second piece: the next one starts right after what it holds.
      { status: 308, headers: { range: 'bytes=0-14' } },
      { status: 201, json: { id: 'big1' } },
    ]);
    const result = await publishToPlatform('youtube', { fetch: p.fetch, credentials: { ...meta, accountId: 'UC1' }, file: big, caption: 'Full tour', title: 'Villa tour', tags: ['villa'], largeBytes: 20, pieceBytes: 10 });
    expect(result).toEqual({ externalId: 'big1', url: 'https://www.youtube.com/watch?v=big1' });
    expect(p.calls[0]?.url).toBe('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status');
    expect(p.calls[0]?.headers.get('x-upload-content-length')).toBe('25');
    expect(JSON.parse(String(p.calls[0]?.body))).toMatchObject({ snippet: { title: 'Villa tour', description: 'Full tour', tags: ['villa'] }, status: { privacyStatus: 'public' } });
    expect(p.calls.slice(1).map((c) => `${c.method} ${c.url === session} ${c.headers.get('content-range')} ${size(c.body)}`)).toEqual([
      'PUT true bytes 0-9/25 10', 'PUT true bytes 10-19/25 10', 'PUT true bytes 15-24/25 10',
    ]);
  });

  it('keeps small YouTube videos on the single request', async () => {
    const p = pieces([{ json: { id: 'small1' } }]);
    await publishToPlatform('youtube', { fetch: p.fetch, credentials: { ...meta, accountId: 'UC1' }, file: big, caption: '', title: 'T' });
    expect(p.calls[0]?.url).toContain('uploadType=multipart');
  });

  it('never calls a YouTube post sent when a piece fails early, and asks for a check when the last piece is lost', async () => {
    const youtube = { ...meta, accountId: 'UC1' };
    const send = (replies: RawReply[]) => failure(publishToPlatform('youtube', { fetch: pieces(replies).fetch, credentials: youtube, file: big, caption: '', title: 'T', largeBytes: 20, pieceBytes: 10 }));
    expect(await send([{ status: 403, json: { error: { errors: [{ reason: 'quotaExceeded' }] } } }])).toEqual({ category: 'rate-limit', posted: 'no' });
    expect(await send([{ headers: { location: 'https://elsewhere.example.invalid/upload' } }])).toEqual({ category: 'refused', posted: 'no' });
    expect(await send([{ headers: { location: session } }, new Error('socket closed')])).toEqual({ category: 'network', posted: 'no' });
    expect(await send([{ headers: { location: session } }, { status: 308, headers: { range: 'bytes=0-9' } }, { status: 308 }])).toEqual({ category: 'refused', posted: 'no' });
    expect(await send([{ headers: { location: session } }, { status: 308, headers: { range: 'bytes=0-9' } }, { status: 308, headers: { range: 'bytes=0-19' } }, new Error('socket closed')])).toEqual({ category: 'network', posted: 'unknown' });
    expect(await send([{ headers: { location: session } }, { status: 308, headers: { range: 'bytes=0-9' } }, { status: 308, headers: { range: 'bytes=0-19' } }, { status: 503 }])).toEqual({ category: 'refused', posted: 'unknown' });
  });

  it('sends a large Facebook video in the pieces Facebook asks for, then finishes with the caption', async () => {
    const p = pieces([
      { json: { upload_session_id: 's1', video_id: 'v77', start_offset: '0', end_offset: '10' } },
      { json: { start_offset: '10', end_offset: '25' } },
      { json: { start_offset: '25', end_offset: '25' } },
      { json: { success: true } },
    ]);
    const result = await publishToPlatform('facebook', { fetch: p.fetch, credentials: meta, file: big, caption: 'Full walkthrough', title: 'Tour', largeBytes: 20 });
    expect(result).toEqual({ externalId: 'v77', url: 'https://www.facebook.com/1234/videos/v77' });
    const fields = p.calls.map((c) => { if (!(c.body instanceof FormData)) throw new Error('Expected a form upload'); return c.body; });
    expect(p.calls.every((c) => c.url === 'https://graph-video.facebook.com/v21.0/1234/videos')).toBe(true);
    expect(fields.map((f) => f.get('upload_phase'))).toEqual(['start', 'transfer', 'transfer', 'finish']);
    expect(fields[0]?.get('file_size')).toBe('25');
    expect([fields[1], fields[2]].map((f) => [f?.get('start_offset'), size(f?.get('video_file_chunk'))])).toEqual([['0', 10], ['10', 15]]);
    expect(fields[3]?.get('description')).toBe('Full walkthrough');
    expect(fields[3]?.get('upload_session_id')).toBe('s1');
  });

  it('stops a large Facebook video that Facebook does not move forward, and asks for a check when the finish is lost', async () => {
    const send = (replies: RawReply[]) => failure(publishToPlatform('facebook', { fetch: pieces(replies).fetch, credentials: meta, file: big, caption: '', title: 'T', largeBytes: 20 }));
    const start: RawReply = { json: { upload_session_id: 's1', video_id: 'v1', start_offset: '0', end_offset: '10' } };
    expect(await send([{ status: 400, json: { error: { code: 190 } } }])).toEqual({ category: 'auth', posted: 'no' });
    expect(await send([start, { json: { start_offset: '0', end_offset: '10' } }])).toEqual({ category: 'refused', posted: 'no' });
    expect(await send([start, { json: { start_offset: '10', end_offset: '10' } }])).toEqual({ category: 'refused', posted: 'no' });
    expect(await send([start, { json: { start_offset: '25', end_offset: '25' } }, new Error('socket closed')])).toEqual({ category: 'network', posted: 'unknown' });
    expect(await send([start, { json: { start_offset: '25', end_offset: '25' } }, { status: 500 }])).toEqual({ category: 'refused', posted: 'unknown' });
  });
});
