/** Node-only: what the Social Media analytics dashboard shows. Everything here is read from the tables the reading job fills
 * (`refreshPlatform` in social-reports.mjs); nothing is estimated, and a figure a platform did not report is null, never zero.
 * Period figures (hostinger_social_daily_metrics, hostinger_social_post_daily) are kept apart from lifetime totals (hostinger_social_platform_posts). */
import { z } from 'zod';
import { socialIso, socialScope } from './social.mjs';
import { addDays, daySpan, daysBetween, derive, isDay, periodTotals, previousRange } from './social-insights-rules.mjs';
import { VIDEO_ROWS_LIMIT } from './social-insights-sync.mjs';

const PLATFORMS = ['youtube', 'facebook', 'instagram'];
const MAX_DAYS = 366;
const day = z.string().refine(isDay);
const numberOrNull = (value) => (value === null || value === undefined ? null : Number(value));
export const indiaDay = (date) => new Date(date.getTime() + 330 * 60000).toISOString().slice(0, 10);

/** The chosen days and the period of the same length just before them. Without input: the last 30 days in India time. */
export function insightRange(input, now = new Date()) {
  const d = z.object({ from: day.optional(), to: day.optional() }).strict().parse(input ?? {});
  const to = d.to ?? indiaDay(now), from = d.from ?? addDays(to, -29);
  if (from > to) throw new Error('invalid-date-range');
  if (daySpan(from, to) > MAX_DAYS) throw new Error('date-range-too-long');
  return { from, to, previous: previousRange(from, to), days: daySpan(from, to) };
}

/** Account analytics for the chosen days and the period before them. Account-wide, so Head, Manager and Super Admin only. */
export async function socialInsights(pool, token, input, now = new Date()) {
  const range = insightRange(input, now);
  const a = await socialScope(pool, token);
  if (!a.manager) throw new Error('permission-denied');
  const { from, to, previous } = range;
  let metrics, details, perVideo, sync;
  try {
    [metrics] = await pool.execute("SELECT platform,DATE_FORMAT(day,'%Y-%m-%d') day,metric,value FROM hostinger_social_daily_metrics WHERE day BETWEEN ? AND ?", [previous.from, to]);
    [details] = await pool.execute(`SELECT p.platform,p.external_id,p.title,p.url,p.published_at,p.views,p.likes,p.comments,p.shares,p.reach,p.fetched_at,d.thumbnail_url,d.duration_seconds,d.kind,
      EXISTS (SELECT 1 FROM hostinger_social_publish_jobs j WHERE j.platform=p.platform AND j.external_id=p.external_id) crm
      FROM hostinger_social_platform_posts p LEFT JOIN hostinger_social_post_details d ON d.platform=p.platform AND d.external_id=p.external_id ORDER BY p.published_at DESC LIMIT 1000`);
    [perVideo] = await pool.execute("SELECT external_id,SUM(views) views,SUM(watch_minutes) watch_minutes,SUM(likes) likes,SUM(comments) comments,SUM(shares) shares,SUM(subscribers) subscribers FROM hostinger_social_post_daily WHERE platform='youtube' AND day BETWEEN ? AND ? GROUP BY external_id", [from, to]);
    [sync] = await pool.execute('SELECT platform,last_attempt_at,last_success_at,last_error FROM hostinger_social_sync_state');
  } catch (error) {
    if (error?.code === 'ER_NO_SUCH_TABLE') return { ready: false, ...range, platforms: [], posts: [] };
    throw error;
  }
  const [connected] = await pool.execute('SELECT platform FROM hostinger_social_accounts');
  const [accounts] = await pool.execute('SELECT s.platform,s.followers,s.views,s.posts FROM hostinger_social_account_analytics s WHERE s.day = (SELECT MAX(d.day) FROM hostinger_social_account_analytics d WHERE d.platform = s.platform)');

  const byPlatform = new Map(PLATFORMS.map((platform) => [platform, new Map()]));
  const videoRows = new Map();
  for (const row of metrics) {
    const days = byPlatform.get(row.platform);
    if (!days) continue;
    if (row.metric === 'video_rows') { if (row.platform === 'youtube') videoRows.set(row.day, Number(row.value)); continue; }
    if (!days.has(row.day)) days.set(row.day, {});
    days.get(row.day)[row.metric] = Number(row.value);
  }
  const nowDays = daysBetween(from, to), beforeDays = daysBetween(previous.from, previous.to);
  const platforms = PLATFORMS.map((platform) => {
    const byDay = byPlatform.get(platform), state = sync.find((row) => row.platform === platform), account = accounts.find((row) => row.platform === platform);
    const series = (list) => list.map((d) => ({ day: d, figures: derive(platform, byDay.get(d) ?? {}) }));
    return {
      platform, connected: connected.some((row) => row.platform === platform),
      followers: numberOrNull(account?.followers), lifetimeViews: numberOrNull(account?.views), lifetimePosts: numberOrNull(account?.posts),
      lastSuccessAt: socialIso(state?.last_success_at), lastAttemptAt: socialIso(state?.last_attempt_at), lastError: state?.last_error ?? null,
      current: periodTotals(platform, byDay, nowDays), previous: periodTotals(platform, byDay, beforeDays),
      daily: series(nowDays), previousDaily: series(beforeDays),
    };
  });

  // A video YouTube did not list for a day earned nothing that day only when the whole list was read; otherwise its period figures are not available.
  const reported = nowDays.filter((d) => byPlatform.get('youtube').get(d)?.views !== undefined);
  const read = reported.filter((d) => videoRows.has(d));
  const complete = reported.length > 0 && read.length === reported.length && read.every((d) => videoRows.get(d) < VIDEO_ROWS_LIMIT);
  const earned = new Map(perVideo.map((row) => [row.external_id, { views: numberOrNull(row.views), watchMinutes: numberOrNull(row.watch_minutes), likes: numberOrNull(row.likes), comments: numberOrNull(row.comments), shares: numberOrNull(row.shares), subscribers: numberOrNull(row.subscribers) }]));
  const nothing = { views: 0, watchMinutes: 0, likes: 0, comments: 0, shares: 0, subscribers: 0 };
  const posts = details.map((p) => {
    const publishedAt = socialIso(p.published_at);
    return {
      platform: p.platform, id: p.external_id, title: p.title, url: p.url ?? null, publishedAt, publishedDay: publishedAt ? indiaDay(new Date(publishedAt)) : null,
      kind: p.kind ?? null, thumbnail: p.thumbnail_url ?? null, durationSeconds: numberOrNull(p.duration_seconds), fromCrm: Number(p.crm) === 1, fetchedAt: socialIso(p.fetched_at),
      lifetime: { views: numberOrNull(p.views), likes: numberOrNull(p.likes), comments: numberOrNull(p.comments), shares: numberOrNull(p.shares), reach: numberOrNull(p.reach) },
      period: p.platform === 'youtube' ? (earned.get(p.external_id) ?? (complete ? nothing : null)) : null,
    };
  });
  return { ready: true, ...range, platforms, posts, videoCoverage: { reportedDays: reported.length, readDays: read.length, complete } };
}
