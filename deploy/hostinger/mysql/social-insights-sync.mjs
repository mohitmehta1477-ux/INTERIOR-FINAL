/** Node-only: stores the day-by-day figures of a connected account. Part of the one reading job (`refreshPlatform` in social-reports.mjs),
 * so there is no second timer. Every row is an upsert keyed by platform, day and figure: reading a day again never counts it twice. */
import { facebookDaily, instagramDaily, youtubeAnalytics } from './social-insights-platforms.mjs';
import { addDays } from './social-insights-rules.mjs';

/** How far back the first reading goes. Instagram only gives its daily series for the last 30 days. */
const HISTORY_DAYS = { youtube: 90, facebook: 90, instagram: 29 };
/** Platforms correct their latest days for a while, so these are read again on every pass. */
const REREAD_DAYS = 3;
/** Each video's figures are one request per day; a pass takes this many days and the next pass continues, so the first reading never runs for minutes. */
const VIDEO_DAYS_PER_PASS = 30;
/** YouTube Analytics lists at most this many videos for one day. */
export const VIDEO_ROWS_LIMIT = 200;
const missing = (error) => error?.code === 'ER_NO_SUCH_TABLE';

/** Writes down that a reading was tried, and when it last worked. Waits quietly until the table is imported. */
export async function noteInsightSync(pool, platform, reason = null) {
  try {
    await pool.execute('INSERT INTO hostinger_social_sync_state (platform,last_attempt_at,last_success_at,last_error) VALUES (?,UTC_TIMESTAMP(6),IF(? IS NULL,UTC_TIMESTAMP(6),NULL),?) ON DUPLICATE KEY UPDATE last_attempt_at=VALUES(last_attempt_at),last_success_at=IF(VALUES(last_error) IS NULL,VALUES(last_attempt_at),last_success_at),last_error=VALUES(last_error)', [platform, reason, reason]);
  } catch (error) { if (!missing(error)) throw error; }
}

/** Keeps each listed post's picture, length and kind beside its figures. */
export async function storePostDetails(pool, platform, posts) {
  const rows = posts.map((p) => [platform, p.externalId, p.thumbnail ?? null, p.durationSeconds ?? null, p.kind ?? null]);
  if (!rows.length) return;
  try {
    await pool.query('INSERT INTO hostinger_social_post_details (platform,external_id,thumbnail_url,duration_seconds,kind) VALUES ? ON DUPLICATE KEY UPDATE thumbnail_url=VALUES(thumbnail_url),duration_seconds=VALUES(duration_seconds),kind=VALUES(kind)', [rows]);
  } catch (error) { if (!missing(error)) throw error; }
}

async function storeDays(pool, platform, days) {
  const rows = [];
  for (const [day, metrics] of days) for (const [metric, value] of Object.entries(metrics)) rows.push([platform, day, metric, value, new Date()]);
  for (let i = 0; i < rows.length; i += 500) await pool.query('INSERT INTO hostinger_social_daily_metrics (platform,day,metric,value,fetched_at) VALUES ? ON DUPLICATE KEY UPDATE value=VALUES(value),fetched_at=VALUES(fetched_at)', [rows.slice(i, i + 500)]);
}

/** Each video's figures for the days YouTube has reported: the latest days again, then older days not read yet, newest first. */
async function storeVideoDays(pool, analytics, today) {
  const [reported] = await pool.execute("SELECT DATE_FORMAT(d.day,'%Y-%m-%d') day, MAX(d.metric='video_rows') done FROM hostinger_social_daily_metrics d WHERE d.platform='youtube' AND d.day >= ? GROUP BY d.day ORDER BY d.day DESC", [addDays(today, -HISTORY_DAYS.youtube)]);
  const recent = addDays(today, -REREAD_DAYS - 2);
  const due = reported.filter((row) => !Number(row.done) || row.day >= recent).slice(0, VIDEO_DAYS_PER_PASS);
  let read = 0;
  for (const { day } of due) {
    const videos = await analytics.videoDay(day);
    if (videos === null) continue;
    const rows = videos.map((v) => ['youtube', v.externalId, day, v.views, v.watchMinutes, v.likes, v.comments, v.shares, v.subscribers, new Date()]);
    if (rows.length) await pool.query('INSERT INTO hostinger_social_post_daily (platform,external_id,day,views,watch_minutes,likes,comments,shares,subscribers,fetched_at) VALUES ? ON DUPLICATE KEY UPDATE views=VALUES(views),watch_minutes=VALUES(watch_minutes),likes=VALUES(likes),comments=VALUES(comments),shares=VALUES(shares),subscribers=VALUES(subscribers),fetched_at=VALUES(fetched_at)', [rows]);
    // How many videos YouTube listed for the day: a full list may have left some out, so a video missing from it is "not available", not zero.
    await storeDays(pool, 'youtube', new Map([[day, { video_rows: rows.length }]]));
    read += 1;
  }
  return read;
}

/** Reads and stores the daily figures of one account. Returns how many days were stored, or `ready: false` until the tables are imported. */
export async function syncDailyInsights(pool, platform, credentials, deps, now = new Date()) {
  let last;
  try { [[last]] = await pool.execute("SELECT DATE_FORMAT(MAX(day),'%Y-%m-%d') day FROM hostinger_social_daily_metrics WHERE platform = ? AND metric <> 'video_rows'", [platform]); }
  catch (error) { if (missing(error)) return { ready: false, days: 0 }; throw error; }
  const today = now.toISOString().slice(0, 10), earliest = addDays(today, -(HISTORY_DAYS[platform] ?? 29));
  const resume = last?.day ? addDays(last.day, -REREAD_DAYS) : earliest;
  const from = resume > earliest ? resume : earliest;
  let days, videoDays = 0;
  if (platform === 'youtube') {
    const analytics = await youtubeAnalytics(deps.fetch, credentials);
    days = await analytics.daily(from, today);
    await storeDays(pool, platform, days);
    videoDays = await storeVideoDays(pool, analytics, today);
  } else {
    days = platform === 'facebook' ? await facebookDaily(deps.fetch, credentials, from, today) : await instagramDaily(deps.fetch, credentials, from, today);
    await storeDays(pool, platform, days);
  }
  return { ready: true, days: days.size, videoDays };
}
