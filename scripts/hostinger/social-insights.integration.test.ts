import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';
import { syncDailyInsights } from '../../deploy/hostinger/mysql/social-insights-sync.mjs';
import { growthPercent, previousRange, sumGiven } from '../../deploy/hostinger/mysql/social-insights-rules.mjs';
import { linkSocialHrms } from './social-hrms';

const socketPath = process.env.HOSTINGER_TEST_SOCKET;
/** A day in India time, n days before today. */
const day = (n: number) => new Date(Date.now() + 330 * 60000 - n * 86400000).toISOString().slice(0, 10);

const find = <T extends { platform: string }>(list: T[], name: string) => list.find((p) => p.platform === name);
const names = (list: string[]) => list.map((name) => ({ name }));
describe('analytics dashboard rules', () => {
  it('compares with the period of the same length just before, and never turns a missing figure into zero', () => {
    expect(previousRange('2026-12-08', '2026-12-14')).toEqual({ from: '2026-12-01', to: '2026-12-07' });
    expect(sumGiven([null, undefined])).toBeNull();
    expect(sumGiven([null, 4, 0])).toBe(4);
    expect(growthPercent(150, 100)).toBe(50);
    expect(growthPercent(50, 100)).toBe(-50);
    expect(growthPercent(50, null)).toBeNull();
    expect(growthPercent(50, 0)).toBeNull();
    expect(growthPercent(null, 100)).toBeNull();
  });
});

describe.skipIf(!socketPath)('Hostinger social analytics dashboard on isolated MySQL', () => {
  let pool: mysql.Pool, handler: (r: Request) => Promise<Response>;
  const origin = 'https://crm.example.invalid';
  const head = randomUUID(), manager = randomUUID(), editor = randomUUID(), designer = randomUUID(), social = randomUUID();
  const tokens = new Map<string, string>();
  async function call(id: string, action: string, data?: unknown) {
    const res = await handler(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin, cookie: `__Host-crm_session=${tokens.get(id)}` }, body: JSON.stringify(data === undefined ? { action } : { action, data }) }));
    return { status: res.status, body: await res.json() };
  }
  const metric = (platform: string, d: string, name: string, value: number) => pool.execute('INSERT INTO hostinger_social_daily_metrics (platform,day,metric,value,fetched_at) VALUES (?,?,?,?,UTC_TIMESTAMP(6)) ON DUPLICATE KEY UPDATE value=VALUES(value)', [platform, d, name, value]);

  beforeAll(async () => {
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('CREATE DATABASE social_insights_test'); await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'social_insights_test', multipleStatements: true, timezone: 'Z', dateStrings: true });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/social-schema.sql', 'mysql/social-publish-schema.sql', 'mysql/social-workflow-schema.sql', 'mysql/social-media-schema.sql', 'mysql/social-analytics-schema.sql', 'mysql/social-insights-schema.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    await pool.execute("INSERT INTO departments (id,name,head_id) VALUES (?,'Social Media',?)", [social, head]);
    const people: [string, string, string | null, string][] = [[head, 'team_head', null, 'Social Media Head'], [manager, 'team_member', head, 'Social Media Manager'], [editor, 'team_member', manager, 'Video Editor'], [designer, 'team_member', manager, 'Graphic Designer']];
    for (const [id, role, mgr, designation] of people) {
      await pool.execute('INSERT INTO profiles (id,email,full_name,phone,is_active,joined_on,department_id,manager_id,designation) VALUES (?,?,?,?,1,?,?,?,?)', [id, `${id}@example.invalid`, designation, '+919800000001', '2026-01-01', social, mgr, designation]);
      await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)', [randomUUID(), id, role]);
      await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?,?,UTC_TIMESTAMP(6))', [id, `${id}@example.invalid`]);
      const s = createSession(); tokens.set(id, s.token); await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)', [s.tokenHash, id, s.expiresAt]);
    }
    await linkSocialHrms(pool, social);
    handler = createAccountHandler({ pool, origin, consumeRateLimit: async () => true, socialFetch: async () => { throw new Error('unexpected request'); } });
  });
  afterAll(async () => { if (pool) { await pool.query('DROP DATABASE social_insights_test'); await pool.end(); } });

  it('keeps views earned in the chosen days apart from lifetime views, compares with the days before, and leaves unreported figures empty', async () => {
    for (const [d, name, value] of [[day(1), 'views', 100], [day(1), 'watch_minutes', 50], [day(1), 'subscribers_gained', 5], [day(1), 'subscribers_lost', 1], [day(1), 'likes', 10], [day(1), 'shorts_views', 40], [day(1), 'long_views', 60], [day(1), 'video_rows', 1],
      [day(2), 'views', 200], [day(2), 'watch_minutes', 150], [day(2), 'subscribers_gained', 3], [day(2), 'video_rows', 1], [day(35), 'views', 150]] as const) await metric('youtube', d, name, value);
    await pool.execute("INSERT INTO hostinger_social_platform_posts (platform,external_id,title,url,published_at,views,likes,comments,shares,reach,fetched_at) VALUES ('youtube','vid1','Launch reel','https://www.youtube.com/watch?v=vid1',UTC_TIMESTAMP(6) - INTERVAL 2 DAY,120000,90,NULL,NULL,NULL,UTC_TIMESTAMP(6)),('youtube','out1','Old tour','https://www.youtube.com/watch?v=out1',UTC_TIMESTAMP(6) - INTERVAL 400 DAY,300,10,2,NULL,NULL,UTC_TIMESTAMP(6))");
    await pool.execute("INSERT INTO hostinger_social_post_details (platform,external_id,thumbnail_url,duration_seconds,kind) VALUES ('youtube','vid1','https://i.ytimg.com/vi/vid1/mqdefault.jpg',45,'short'),('youtube','out1',NULL,600,'video')");
    await pool.execute("INSERT INTO hostinger_social_post_daily (platform,external_id,day,views,watch_minutes,likes,comments,shares,subscribers,fetched_at) VALUES ('youtube','vid1',?,30,12,NULL,NULL,NULL,1,UTC_TIMESTAMP(6)),('youtube','vid1',?,20,NULL,NULL,NULL,NULL,NULL,UTC_TIMESTAMP(6))", [day(1), day(2)]);
    await pool.execute("INSERT INTO hostinger_social_sync_state (platform,last_attempt_at,last_success_at,last_error) VALUES ('youtube',UTC_TIMESTAMP(6),UTC_TIMESTAMP(6),NULL)");

    expect((await call(editor, 'social-insights')).status).toBe(403);
    const body = (await call(manager, 'social-insights')).body;
    expect(body).toMatchObject({ ready: true, from: day(29), to: day(0), previous: { from: day(59), to: day(30) }, days: 30 });
    const yt = find<{ platform: string; current: { figures: Record<string, number | null>; daysReported: number }; previous: { figures: Record<string, number | null> }; daily: { day: string; figures: Record<string, number | null> }[]; lastSuccessAt: string | null }>(body.platforms, 'youtube')!;
    expect(yt.current).toMatchObject({ daysReported: 2, figures: { views: 300, watch_minutes: 200, subscribers_net: 7, avg_view_seconds: 40, likes: 10, engagement: 10, shorts_views: 40, long_views: 60 } });
    expect(yt.current.figures['comments']).toBeUndefined();
    expect(yt.previous.figures).toMatchObject({ views: 150 });
    expect(yt.lastSuccessAt).not.toBeNull();
    expect(yt.daily).toHaveLength(30);
    expect(yt.daily.find((d) => d.day === day(2))?.figures).toMatchObject({ views: 200, avg_view_seconds: 45 });
    expect(yt.daily.find((d) => d.day === day(5))?.figures['views']).toBeUndefined();
    // A platform with nothing read reports nothing, not zero.
    expect(find<{ platform: string; connected: boolean; current: { figures: Record<string, number>; daysReported: number } }>(body.platforms, 'facebook')).toMatchObject({ connected: false, current: { figures: {}, daysReported: 0 } });
    const posts: { id: string; kind: string; durationSeconds: number; lifetime: { views: number }; period: Record<string, number | null> | null }[] = body.posts;
    expect(posts.find((p) => p.id === 'vid1')).toMatchObject({ kind: 'short', durationSeconds: 45, lifetime: { views: 120000 }, period: { views: 50, watchMinutes: 12, likes: null } });
    // Every day's video list was read in full, so a video missing from it earned nothing in these days.
    expect(posts.find((p) => p.id === 'out1')).toMatchObject({ kind: 'video', lifetime: { views: 300 }, period: { views: 0 } });
    // A full list may have left videos out: their figures for the days are then not available.
    await metric('youtube', day(2), 'video_rows', 200);
    expect((await call(head, 'social-insights')).body.posts.find((p: { id: string }) => p.id === 'out1').period).toBeNull();
    const week = (await call(manager, 'social-insights', { from: day(1), to: day(1) })).body;
    expect(find<{ platform: string; current: { figures: Record<string, number> } }>(week.platforms, 'youtube')?.current.figures).toMatchObject({ views: 100 });
    expect((await call(manager, 'social-insights', { from: day(1), to: day(5) })).status).toBe(400);
  });

  it('stores what YouTube Analytics reports per day without counting a day twice', async () => {
    await pool.query('DELETE FROM hostinger_social_daily_metrics; DELETE FROM hostinger_social_post_daily');
    const d = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const fetch = async (url: string | URL) => {
      const q = new URL(String(url)).searchParams, dims = q.get('dimensions');
      const json = dims === 'day' ? { columnHeaders: names(['day', 'views', 'estimatedMinutesWatched', 'subscribersGained', 'subscribersLost', 'likes', 'comments', 'shares']), rows: [[d, 100, 50, 5, 1, 10, 2, 1]] }
        : dims === 'day,creatorContentType' ? { columnHeaders: names(['day', 'creatorContentType', 'views', 'estimatedMinutesWatched', 'likes', 'comments', 'shares']), rows: [[d, 'SHORTS', 40, 5, 4, 1, 0]] }
          : { columnHeaders: names(['video', 'views', 'estimatedMinutesWatched', 'likes', 'comments', 'shares', 'subscribersGained']), rows: [['vid1', 30, 12, 3, 1, 0, 2]] };
      return new Response(JSON.stringify(json));
    };
    const credentials = { accountId: 'UC123', accessToken: 'synthetic-token', clientId: '', clientSecret: '', refreshToken: '' };
    for (let i = 0; i < 2; i += 1) expect(await syncDailyInsights(pool, 'youtube', credentials, { fetch })).toMatchObject({ ready: true, days: 1, videoDays: 1 });
    const [stored] = await pool.query<mysql.RowDataPacket[]>("SELECT metric,value FROM hostinger_social_daily_metrics WHERE platform='youtube' AND day=? ORDER BY metric", [d]);
    expect(Object.fromEntries(stored.map((r) => [r['metric'], Number(r['value'])]))).toMatchObject({ views: 100, watch_minutes: 50, subscribers_gained: 5, subscribers_lost: 1, shorts_views: 40, video_rows: 1 });
    const [videos] = await pool.query<mysql.RowDataPacket[]>('SELECT external_id,views,subscribers FROM hostinger_social_post_daily');
    expect(videos).toHaveLength(1);
    expect(videos[0]).toMatchObject({ external_id: 'vid1', views: 30, subscribers: 2 });
  });

  it('gives the publishing and employee reports for the chosen days, an employee only their own work', async () => {
    const task = async (assignee: string, title: string) => {
      const res = await call(manager, 'social-create', { title, category: 'social_media', priority: 'high', assigneeId: assignee, instructions: 'Post for the page', startAt: new Date(Date.now() - 3600000).toISOString(), deadline: new Date(Date.now() + 48 * 3600000).toISOString(), target: 1 });
      expect(res.status).toBe(201);
      return String(res.body.id);
    };
    const reel = await task(editor, 'Launch reel');
    await task(designer, 'Festive poster');
    await pool.execute("INSERT INTO hostinger_social_publications (id,task_id,platform,published_at,url,status) VALUES (?,?,'youtube',UTC_TIMESTAMP(6),'https://www.youtube.com/watch?v=vid1','published')", [randomUUID(), reel]);
    const report = (await call(manager, 'social-work-report')).body;
    expect(report).toMatchObject({ canManage: true, totals: { assigned: 2, published: 1 }, previousTotals: { assigned: 0, published: 0 } });
    expect(report.employees.map((e: { name: string }) => e.name).toSorted()).toEqual(['Graphic Designer', 'Video Editor']);
    // The post has not been read from YouTube yet: its figures are not available, not zero.
    expect(report.publications).toMatchObject([{ title: 'Launch reel', platform: 'youtube', status: 'published', views: null, likes: null }]);
    const mine = (await call(designer, 'social-work-report')).body;
    expect(mine).toMatchObject({ canManage: false, totals: { assigned: 1, published: 0 }, publications: [] });
    expect(mine.employees.map((e: { id: string }) => e.id)).toEqual([designer]);
  });
});
