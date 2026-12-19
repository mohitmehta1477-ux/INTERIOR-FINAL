/** Pure date and figure rules of the analytics dashboard, shared by the reading job and the reports. No database or network access. */

const DAY_MS = 86400000;
export const isDay = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
/** Days from the first to the last, both counted. */
export const daySpan = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
export const daysBetween = (from, to) => Array.from({ length: Math.max(0, daySpan(from, to)) }, (_, i) => addDays(from, i));
/** The period of the same length that ends the day before `from`. */
export function previousRange(from, to) {
  const n = daySpan(from, to);
  return { from: addDays(from, -n), to: addDays(from, -1) };
}
/** Adds up the figures that were given; "not available" (null) when none was, never zero. */
export function sumGiven(values) {
  const given = values.filter((value) => value !== null && value !== undefined);
  return given.length ? given.reduce((sum, value) => sum + Number(value), 0) : null;
}
/** Average seconds watched per view over a period: total minutes watched over total views. */
export const averageViewSeconds = (watchMinutes, views) => (watchMinutes === null || views === null || views <= 0 ? null : Math.round((watchMinutes * 60) / views));
/** Net change: gained minus lost. Needs the gained figure; a missing "lost" counts as none reported. */
export const net = (gained, lost) => (gained === null ? null : gained - (lost ?? 0));
/** The figures worked out from the ones a platform reports, for one day or a whole period. A figure whose parts are missing stays "not available". */
export function derive(platform, m) {
  const out = { ...m };
  const get = (name) => (m[name] === undefined ? null : m[name]);
  if (platform === 'youtube') {
    out.subscribers_net = net(get('subscribers_gained'), get('subscribers_lost'));
    out.avg_view_seconds = averageViewSeconds(get('watch_minutes'), get('views'));
    out.engagement = sumGiven([get('likes'), get('comments'), get('shares')]);
  }
  if (platform === 'facebook') out.followers_net = net(get('followers_gained'), get('followers_lost'));
  return out;
}
/** Totals of a period from the stored days (`byDay`: day → figures). Only days the platform reported are added; `daysReported` says how many there were. */
export function periodTotals(platform, byDay, days) {
  const names = new Set();
  let daysReported = 0;
  for (const day of days) { const m = byDay.get(day); if (m && Object.keys(m).length) { daysReported += 1; for (const name of Object.keys(m)) names.add(name); } }
  const sums = Object.fromEntries([...names].map((name) => [name, sumGiven(days.map((day) => byDay.get(day)?.[name]))]));
  return { figures: derive(platform, sums), daysReported };
}
/** Growth against the previous period in percent, one decimal; "not available" when either side is missing or there is nothing to compare with. */
export function growthPercent(current, previous) {
  if (current === null || current === undefined || previous === null || previous === undefined || previous === 0) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}
