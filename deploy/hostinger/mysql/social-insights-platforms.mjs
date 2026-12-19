/** Node-only: the day-by-day figures asked from YouTube Analytics, Facebook Page insights and Instagram account insights.
 * Read-only. No database access here. A figure a platform does not give stays out of the result; nothing is ever estimated. */
import { GRAPH, PlatformError, googleAccessToken, googleCategory, metaCategory, platformCall } from './social-platforms.mjs';
import { addDays, daysBetween } from './social-insights-rules.mjs';

const REPORTS = 'https://youtubeanalytics.googleapis.com/v2/reports';
const number = (value) => { const n = Number(value); return value === null || value === undefined || value === '' || !Number.isFinite(n) ? null : n; };
/** A refused or unsupported figure is simply not available; a rejected sign-in still stops the reading. */
async function optional(run) {
  try { return await run(); } catch (error) { if (error instanceof PlatformError && error.category !== 'auth') return null; throw error; }
}
/** A YouTube Analytics reply as one object per row, keyed by the column names the reply itself states. */
function table(body) {
  const names = (Array.isArray(body?.columnHeaders) ? body.columnHeaders : []).map((h) => String(h?.name ?? ''));
  return (Array.isArray(body?.rows) ? body.rows : []).filter((row) => Array.isArray(row)).map((row) => Object.fromEntries(names.map((name, i) => [name, row[i]])));
}
const put = (days, day, name, value) => {
  if (value === null || typeof day !== 'string') return;
  if (!days.has(day)) days.set(day, {});
  days.get(day)[name] = value;
};
const CONTENT_TYPES = { SHORTS: 'shorts', VIDEO_ON_DEMAND: 'long', LIVE_STREAM: 'live' };
const CHANNEL_METRICS = [['views', 'views'], ['estimatedMinutesWatched', 'watch_minutes'], ['subscribersGained', 'subscribers_gained'], ['subscribersLost', 'subscribers_lost'], ['likes', 'likes'], ['comments', 'comments'], ['shares', 'shares']];
const TYPE_METRICS = [['views', 'views'], ['estimatedMinutesWatched', 'watch_minutes'], ['likes', 'likes'], ['comments', 'comments'], ['shares', 'shares']];

/** One signed-in reading of YouTube Analytics. `daily` is the channel per day (and per day for Shorts, long videos and live streams);
 * `videoDay` is what each video earned on one day. Both are what YouTube Analytics reports for those days, not lifetime totals. */
export async function youtubeAnalytics(f, credentials) {
  const token = await googleAccessToken(f, credentials);
  const get = (params) => platformCall(f, `${REPORTS}?${new URLSearchParams({ ids: 'channel==MINE', ...params })}`, { method: 'GET', headers: { authorization: `Bearer ${token}` } }, googleCategory);
  return {
    async daily(from, to) {
      const days = new Map();
      const channel = await optional(() => get({ startDate: from, endDate: to, dimensions: 'day', sort: 'day', metrics: CHANNEL_METRICS.map(([name]) => name).join(',') }));
      for (const row of table(channel)) for (const [name, key] of CHANNEL_METRICS) put(days, row.day, key, number(row[name]));
      const types = await optional(() => get({ startDate: from, endDate: to, dimensions: 'day,creatorContentType', sort: 'day', metrics: TYPE_METRICS.map(([name]) => name).join(',') }));
      for (const row of table(types)) {
        const prefix = CONTENT_TYPES[row.creatorContentType];
        // Only days the channel report itself covers are kept, so a split never appears for a day YouTube has not reported yet.
        if (prefix && days.has(row.day)) for (const [name, key] of TYPE_METRICS) put(days, row.day, `${prefix}_${key}`, number(row[name]));
      }
      return days;
    },
    async videoDay(day) {
      const body = await optional(() => get({ startDate: day, endDate: day, dimensions: 'video', sort: '-views', maxResults: '200', metrics: 'views,estimatedMinutesWatched,likes,comments,shares,subscribersGained' }));
      if (!body) return null;
      return table(body).filter((row) => typeof row.video === 'string').map((row) => ({ externalId: row.video, views: number(row.views), watchMinutes: number(row.estimatedMinutesWatched), likes: number(row.likes), comments: number(row.comments), shares: number(row.shares), subscribers: number(row.subscribersGained) }));
    },
  };
}

/** Meta dates a daily value by the end of its day; the day it describes is the one before. */
const metaDay = (endTime) => { const at = Date.parse(typeof endTime === 'string' ? endTime : ''); return Number.isNaN(at) ? null : new Date(at - 86400000).toISOString().slice(0, 10); };
const series = (body) => { const values = Array.isArray(body?.data) ? body.data[0]?.values : null; return Array.isArray(values) ? values : []; };

/** Page insights, one request per figure so a figure Facebook no longer gives cannot take the others with it. */
const FACEBOOK_METRICS = [['page_impressions_unique', 'reach'], ['page_media_view', 'views'], ['page_post_engagements', 'engagement'], ['page_daily_follows_unique', 'followers_gained'], ['page_daily_unfollows_unique', 'followers_lost'], ['page_video_views', 'video_views'], ['page_views_total', 'visits']];
export async function facebookDaily(f, credentials, from, to) {
  const days = new Map(), account = encodeURIComponent(credentials.accountId);
  const read = (metric) => optional(() => platformCall(f, `${GRAPH}/${account}/insights?${new URLSearchParams({ metric, period: 'day', since: from, until: addDays(to, 1), access_token: credentials.accessToken })}`, { method: 'GET' }, metaCategory));
  for (const [metric, key] of FACEBOOK_METRICS) for (const item of series(await read(metric))) put(days, metaDay(item?.end_time), key, number(item?.value));
  // Older Pages still report impressions where the newer "views" figure is not given.
  if (![...days.values()].some((d) => d.views !== undefined)) for (const item of series(await read('page_impressions'))) put(days, metaDay(item?.end_time), 'views', number(item?.value));
  return days;
}

const unix = (day) => String(Math.floor(Date.parse(`${day}T00:00:00Z`) / 1000));
const INSTAGRAM_TOTALS = [['views', 'views'], ['total_interactions', 'engagement'], ['likes', 'likes'], ['comments', 'comments'], ['shares', 'shares'], ['profile_views', 'visits']];
/** Instagram gives reach and new followers as a daily series (30 days at most) and the other figures as one total per request, so those are asked a day at a time. */
export async function instagramDaily(f, credentials, from, to) {
  const days = new Map(), account = encodeURIComponent(credentials.accountId), token = credentials.accessToken;
  const get = (params) => optional(() => platformCall(f, `${GRAPH}/${account}/insights?${new URLSearchParams({ ...params, access_token: token })}`, { method: 'GET' }, metaCategory));
  for (const [metric, key] of [['reach', 'reach'], ['follower_count', 'followers_gained']]) {
    for (const item of series(await get({ metric, period: 'day', since: unix(from), until: unix(addDays(to, 1)) }))) put(days, metaDay(item?.end_time), key, number(item?.value));
  }
  const all = daysBetween(from, to);
  for (let i = 0; i < all.length; i += 5) {
    const part = all.slice(i, i + 5);
    const read = await Promise.all(part.map((day) => get({ metric: INSTAGRAM_TOTALS.map(([name]) => name).join(','), period: 'day', metric_type: 'total_value', since: unix(day), until: unix(addDays(day, 1)) })));
    part.forEach((day, n) => {
      for (const row of Array.isArray(read[n]?.data) ? read[n].data : []) {
        const key = INSTAGRAM_TOTALS.find(([name]) => name === row?.name)?.[1];
        if (key) put(days, day, key, number(row?.total_value?.value));
      }
    });
  }
  return days;
}
