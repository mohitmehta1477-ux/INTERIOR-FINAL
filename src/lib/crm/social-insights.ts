/** Browser-safe: what the Social Media analytics dashboard reads from the server, and the pure rules it shows them by.
 * A figure a platform did not report is null and is shown as "N/A"; it is never turned into zero. */
import { socialRequest } from "./social";

export type Figures = Record<string, number | null>;
export interface InsightPeriod { figures: Figures; daysReported: number }
export interface InsightDay { day: string; figures: Figures }
export interface InsightPlatform {
  platform: string; connected: boolean; followers: number | null; lifetimeViews: number | null; lifetimePosts: number | null;
  lastSuccessAt: string | null; lastAttemptAt: string | null; lastError: string | null;
  current: InsightPeriod; previous: InsightPeriod; daily: InsightDay[]; previousDaily: InsightDay[];
}
/** `lifetime` is the post's total since it was published; `period` is what it earned in the chosen days (YouTube only, null when not available). */
export interface InsightPost {
  platform: string; id: string; title: string; url: string | null; publishedAt: string | null; publishedDay: string | null;
  kind: string | null; thumbnail: string | null; durationSeconds: number | null; fromCrm: boolean; fetchedAt: string | null;
  lifetime: { views: number | null; likes: number | null; comments: number | null; shares: number | null; reach: number | null };
  period: { views: number | null; watchMinutes: number | null; likes: number | null; comments: number | null; shares: number | null; subscribers: number | null } | null;
}
export interface DayRange { from: string; to: string }
export interface SocialInsights { ready: boolean; from: string; to: string; previous: DayRange; days: number; platforms: InsightPlatform[]; posts: InsightPost[]; videoCoverage?: { reportedDays: number; readDays: number; complete: boolean } }
export interface WorkCounts { assigned: number; submitted: number; approved: number; completed: number; onTime: number; revisions: number; published: number }
export interface WorkEmployee extends WorkCounts { id: string; name: string; views: number | null; likes: number | null; comments: number | null; shares: number | null; trackedSeconds: number }
export interface WorkPublication { taskId: string; platform: string; status: string; url: string | null; publishedAt: string | null; scheduledAt: string | null; title: string; category: string; assignee: string | null; views: number | null; likes: number | null; comments: number | null; shares: number | null; reach: number | null; readAt: string | null }
export interface SocialWorkReport { from: string; to: string; previous: DayRange; days: number; canManage: boolean; employees: WorkEmployee[]; totals: WorkCounts; previousTotals: WorkCounts; failed: { platform: string; count: number }[]; publications: WorkPublication[] }

export const socialInsightsApi = {
  insights: (range: Partial<DayRange>) => socialRequest<SocialInsights>("social-insights", range),
  work: (range: Partial<DayRange>) => socialRequest<SocialWorkReport>("social-work-report", range),
};

const DAY_MS = 86400000;
export const isDay = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
/** Today's date in India, where the team works. */
export const indiaDay = (now: number) => new Date(now + 330 * 60000).toISOString().slice(0, 10);

export const RANGE_PRESETS = [["today", "Today"], ["yesterday", "Yesterday"], ["7d", "Last 7 days"], ["30d", "Last 30 days"], ["month", "This month"], ["last-month", "Last month"], ["custom", "Custom"]] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number][0];
export const rangePreset = (value: unknown): RangePreset => RANGE_PRESETS.find(([key]) => key === value)?.[0] ?? "30d";
/** The days a filter covers, both counted. "Custom" has no days of its own. */
export function presetRange(preset: RangePreset, today: string): DayRange | null {
  const monthStart = `${today.slice(0, 7)}-01`;
  switch (preset) {
    case "today": return { from: today, to: today };
    case "yesterday": return { from: addDays(today, -1), to: addDays(today, -1) };
    case "7d": return { from: addDays(today, -6), to: today };
    case "30d": return { from: addDays(today, -29), to: today };
    case "month": return { from: monthStart, to: today };
    case "last-month": { const end = addDays(monthStart, -1); return { from: `${end.slice(0, 7)}-01`, to: end }; }
    case "custom": return null;
  }
}

export const fig = (figures: Figures | undefined, name: string): number | null => figures?.[name] ?? null;
/** Adds up the figures that were given; null when none was. */
export function sumGiven(values: (number | null | undefined)[]): number | null {
  const given = values.filter((value): value is number => typeof value === "number");
  return given.length ? given.reduce((sum, value) => sum + value, 0) : null;
}
/** Growth against the previous period in percent, one decimal; null when either side is missing or there is nothing to compare with. */
export function growthPercent(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}
/** One figure across platforms. The previous total only counts when every platform in the current total also reported the period before, so growth never compares unlike sets. */
export function combined(platforms: InsightPlatform[], key: (platform: string) => string): { current: number | null; previous: number | null } {
  const reported = platforms.filter((p) => fig(p.current.figures, key(p.platform)) !== null);
  const current = sumGiven(reported.map((p) => fig(p.current.figures, key(p.platform))));
  const before = reported.map((p) => fig(p.previous.figures, key(p.platform)));
  return { current, previous: before.length && before.every((value) => value !== null) ? sumGiven(before) : null };
}
/** The figure that says how the audience changed, by platform. */
export const audienceKey = (platform: string) => (platform === "youtube" ? "subscribers_net" : platform === "facebook" ? "followers_net" : "followers_gained");

export type FigureFormat = "number" | "signed" | "minutes" | "seconds" | "percent";
export const NA = "N/A";
const plain = (value: number) => value.toLocaleString("en-IN", { maximumFractionDigits: 1 });
/** "4:05" or "1:02:09". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), rest = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${rest}` : `${m}:${rest}`;
}
export function formatFigure(value: number | null | undefined, format: FigureFormat = "number"): string {
  if (value === null || value === undefined) return NA;
  switch (format) {
    case "signed": return `${value > 0 ? "+" : ""}${plain(value)}`;
    case "minutes": return value >= 60 ? `${plain(value / 60)} h` : `${plain(value)} min`;
    case "seconds": return clock(value);
    case "percent": return `${plain(value)}%`;
    case "number": return plain(value);
  }
}
export const formatDay = (day: string | null, year = true) => (day && isDay(day) ? new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) }) : NA);
export const formatMoment = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : null);

/** Rows in order of one value. A row without the value always comes last, whichever way the order runs. */
const compare = (a: number | string, b: number | string) => (typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "en", { sensitivity: "base" }));
export function sortRows<T>(rows: T[], value: (row: T) => number | string | null, descending: boolean): T[] {
  return rows.toSorted((left, right) => {
    const a = value(left), b = value(right);
    if (a === null || b === null) return a === null ? (b === null ? 0 : 1) : -1;
    return descending ? compare(b, a) : compare(a, b);
  });
}
export function pageOf<T>(rows: T[], page: number, size: number): { rows: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(rows.length / size)), at = Math.min(Math.max(0, page), pages - 1);
  return { rows: rows.slice(at * size, at * size + size), page: at, pages };
}
export const inRange = (post: InsightPost, range: DayRange) => post.publishedDay !== null && post.publishedDay >= range.from && post.publishedDay <= range.to;
export const isShort = (post: InsightPost) => post.kind === "short" || post.kind === "reel";
/** The best and the weakest posts by one figure. Posts without the figure are left out, and no post is listed on both sides. */
export function performers<T>(rows: T[], value: (row: T) => number | null, count = 5): { top: T[]; lowest: T[] } {
  const measured = rows.filter((row) => value(row) !== null);
  const top = sortRows(measured, value, true).slice(0, count);
  const lowest = sortRows(measured.filter((row) => !top.includes(row)), value, false).slice(0, count);
  return { top, lowest };
}
