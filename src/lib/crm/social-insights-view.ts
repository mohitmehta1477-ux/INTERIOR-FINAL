/** Browser-safe: what each part of the analytics dashboard shows, worked out from the server's reply. Pure rules, no requests.
 * A figure a platform did not report stays null all the way to the screen and the files. */
import {
  audienceKey, combined, fig, formatDay, growthPercent, inRange, isShort, sumGiven,
  type DayRange, type FigureFormat, type InsightPlatform, type InsightPost, type SocialInsights, type SocialWorkReport, type WorkCounts,
} from "./social-insights";

export const VIEWS = [["overview", "Overview"], ["youtube", "YouTube"], ["facebook", "Facebook"], ["instagram", "Instagram"]] as const;
export type InsightView = (typeof VIEWS)[number][0];
export type PlatformView = Exclude<InsightView, "overview">;
export const insightView = (value: unknown): InsightView => VIEWS.find(([key]) => key === value)?.[0] ?? "overview";

export interface MetricDef { key: string; title: string; format: FigureFormat }
const metric = (key: string, title: string, format: FigureFormat = "number"): MetricDef => ({ key, title, format });

/** The figures each platform reports for a period, in the order the cards show them. */
export const PLATFORM_METRICS: Record<PlatformView, MetricDef[]> = {
  youtube: [metric("views", "Views"), metric("watch_minutes", "Watch time", "minutes"), metric("avg_view_seconds", "Average view duration", "seconds"), metric("subscribers_net", "Subscribers gained (net)", "signed"), metric("likes", "Likes"), metric("comments", "Comments"), metric("shares", "Shares")],
  facebook: [metric("reach", "Reach"), metric("views", "Views"), metric("engagement", "Engagement"), metric("followers_net", "Followers gained (net)", "signed"), metric("video_views", "Video views"), metric("visits", "Page visits")],
  instagram: [metric("reach", "Reach"), metric("views", "Views"), metric("engagement", "Interactions"), metric("followers_gained", "New followers", "signed"), metric("likes", "Likes"), metric("comments", "Comments"), metric("shares", "Shares"), metric("visits", "Profile visits")],
};
/** The figures added up across platforms on the Overview. "audience" is each platform's own follower or subscriber change. */
export const OVERVIEW_METRICS: MetricDef[] = [metric("views", "Views"), metric("engagement", "Engagement"), metric("reach", "Reach"), metric("audience", "Audience change", "signed")];
export const overviewKey = (name: string) => (platform: string) => (name === "audience" ? audienceKey(platform) : name);
export const metricsFor = (view: InsightView): MetricDef[] => (view === "overview" ? OVERVIEW_METRICS : PLATFORM_METRICS[view]);
/** The chosen figure when the view has it, else the view's first one. */
export function metricOf(view: InsightView, value: unknown): MetricDef {
  const list = metricsFor(view);
  return list.find((m) => m.key === value) ?? list[0] ?? metric("views", "Views");
}

export interface Kpi { key: string; title: string; value: number | null; previous: number | null; growth: number | null; format: FigureFormat; note?: string }
const kpi = (def: MetricDef, value: number | null, previous: number | null): Kpi => ({ key: def.key, title: def.title, value, previous, growth: growthPercent(value, previous), format: def.format });

export function platformKpis(platform: InsightPlatform, view: PlatformView): Kpi[] {
  const cards = PLATFORM_METRICS[view].map((def) => kpi(def, fig(platform.current.figures, def.key), fig(platform.previous.figures, def.key)));
  return [...cards, { key: "audience_total", title: view === "youtube" ? "Subscribers" : "Followers", value: platform.followers, previous: null, growth: null, format: "number", note: "Total today" }];
}

export function overviewKpis(data: SocialInsights): Kpi[] {
  const cards = OVERVIEW_METRICS.map((def) => { const both = combined(data.platforms, overviewKey(def.key)); return kpi(def, both.current, both.previous); });
  const published = data.posts.filter((post) => inRange(post, data)).length;
  return [
    ...cards,
    { key: "audience_total", title: "Total audience", value: sumGiven(data.platforms.map((p) => p.followers)), previous: null, growth: null, format: "number", note: "Subscribers and followers today" },
    { key: "published", title: "Posts published", value: data.ready ? published : null, previous: null, growth: null, format: "number", note: "On the connected accounts in these days" },
  ];
}

export interface TrendPoint { day: string; label: string; current: number | null; previous: number | null; previousDay: string | null }
/** One figure day by day, beside the same day of the period before. */
export function trendSeries(platform: InsightPlatform, key: string): TrendPoint[] {
  return platform.daily.map((d, i) => {
    const before = platform.previousDaily[i];
    return { day: d.day, label: formatDay(d.day, false), current: fig(d.figures, key), previous: before ? fig(before.figures, key) : null, previousDay: before?.day ?? null };
  });
}
export interface OverviewPoint { day: string; label: string; youtube: number | null; facebook: number | null; instagram: number | null }
/** One figure day by day for each platform. */
export function overviewSeries(platforms: InsightPlatform[], name: string): OverviewPoint[] {
  const key = overviewKey(name);
  const at = (platform: string, i: number) => { const p = platforms.find((item) => item.platform === platform); return p ? fig(p.daily[i]?.figures, key(platform)) : null; };
  const days = platforms[0]?.daily ?? [];
  return days.map((d, i) => ({ day: d.day, label: formatDay(d.day, false), youtube: at("youtube", i), facebook: at("facebook", i), instagram: at("instagram", i) }));
}
export interface ComparisonRow { platform: string; current: number | null; previous: number | null; growth: number | null }
export function platformComparison(platforms: InsightPlatform[], name: string): ComparisonRow[] {
  const key = overviewKey(name);
  return platforms.map((p) => { const current = fig(p.current.figures, key(p.platform)), previous = fig(p.previous.figures, key(p.platform)); return { platform: p.platform, current, previous, growth: growthPercent(current, previous) }; });
}

export const CONTENT_TYPES = [["shorts", "Shorts"], ["long", "Long-form videos"], ["live", "Live streams"]] as const;
export interface SplitRow { key: string; title: string; views: number | null; watchMinutes: number | null; likes: number | null; comments: number | null; shares: number | null; share: number | null; published: number | null }
/** YouTube's own split of the period between Shorts, long-form videos and live streams, with each kind's share of the views. */
export function contentSplit(youtube: InsightPlatform, posts: InsightPost[], range: DayRange): SplitRow[] {
  const figures = youtube.current.figures;
  const total = sumGiven(CONTENT_TYPES.map(([key]) => fig(figures, `${key}_views`)));
  const mine = posts.filter((post) => post.platform === "youtube" && inRange(post, range));
  const count: Record<string, number | null> = { shorts: mine.filter((post) => post.kind === "short").length, long: mine.filter((post) => post.kind === "video").length, live: null };
  return CONTENT_TYPES.map(([key, title]) => {
    const views = fig(figures, `${key}_views`);
    return {
      key, title, views, watchMinutes: fig(figures, `${key}_watch_minutes`), likes: fig(figures, `${key}_likes`), comments: fig(figures, `${key}_comments`), shares: fig(figures, `${key}_shares`),
      share: views === null || total === null || total <= 0 ? null : Math.round((views / total) * 1000) / 10, published: count[key] ?? null,
    };
  });
}
export interface SplitPoint { day: string; label: string; shorts: number | null; long: number | null; live: number | null }
export const splitSeries = (youtube: InsightPlatform, name = "views"): SplitPoint[] =>
  youtube.daily.map((d) => ({ day: d.day, label: formatDay(d.day, false), shorts: fig(d.figures, `shorts_${name}`), long: fig(d.figures, `long_${name}`), live: fig(d.figures, `live_${name}`) }));

export const KIND_FILTERS = [["all", "All content"], ["short", "Shorts & Reels"], ["long", "Long-form & other"]] as const;
export type KindFilter = (typeof KIND_FILTERS)[number][0];
export const kindFilter = (value: unknown): KindFilter => KIND_FILTERS.find(([key]) => key === value)?.[0] ?? "all";
const KIND_NAMES: Record<string, string> = { short: "Short", reel: "Reel", video: "Video", image: "Image", carousel: "Carousel", text: "Text", live: "Live" };
export const kindName = (kind: string | null) => (kind ? (KIND_NAMES[kind] ?? kind.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase())) : "Post");

export interface ContentFilter { view: InsightView; kind: KindFilter; only: boolean; q: string; range: DayRange }
/** The posts a table shows: the tab's platform, the kind, optionally only those published in the chosen days, and the title search. */
export function filterPosts(posts: InsightPost[], filter: ContentFilter, search = true): InsightPost[] {
  const words = filter.q.trim().toLowerCase();
  return posts.filter((post) =>
    (filter.view === "overview" || post.platform === filter.view)
    && (filter.kind === "all" || (filter.kind === "short") === isShort(post))
    && (!filter.only || inRange(post, filter.range))
    && (!search || !words || post.title.toLowerCase().includes(words)));
}

export const CONTENT_SORTS: Record<string, (post: InsightPost) => number | string | null> = {
  published: (post) => post.publishedAt,
  title: (post) => post.title || null,
  length: (post) => post.durationSeconds,
  periodViews: (post) => post.period?.views ?? null,
  watch: (post) => post.period?.watchMinutes ?? null,
  views: (post) => post.lifetime.views,
  likes: (post) => post.lifetime.likes,
  comments: (post) => post.lifetime.comments,
  shares: (post) => post.lifetime.shares,
  reach: (post) => post.lifetime.reach,
};
export const contentSort = (value: unknown): string => (typeof value === "string" && Object.hasOwn(CONTENT_SORTS, value) ? value : "published");
export const sortValue = (key: string) => CONTENT_SORTS[contentSort(key)] ?? ((post: InsightPost) => post.publishedAt);

/** What "best" and "weakest" are measured by: views earned in the chosen days where YouTube gives them, else views since publishing. */
export function performanceMeasure(view: InsightView, posts: InsightPost[]): { title: string; value: (post: InsightPost) => number | null } {
  if (view === "youtube" && posts.some((post) => post.period?.views !== null && post.period?.views !== undefined)) return { title: "Views in these days", value: (post) => post.period?.views ?? null };
  return { title: "Views since publishing", value: (post) => post.lifetime.views };
}

export interface PlatformWork { platform: string; published: number; scheduled: number; failed: number; views: number | null; likes: number | null; comments: number | null; shares: number | null; reach: number | null }
/** The publishing report per platform: posts that went out, posts waiting, posts that failed, and the figures read back. */
export function workByPlatform(report: SocialWorkReport): PlatformWork[] {
  const names = [...new Set(["youtube", "facebook", "instagram", ...report.publications.map((p) => p.platform), ...report.failed.map((f) => f.platform)])];
  return names.map((platform) => {
    const rows = report.publications.filter((p) => p.platform === platform), out = rows.filter((p) => p.status === "published");
    return {
      platform, published: out.length, scheduled: rows.filter((p) => p.status === "scheduled").length, failed: report.failed.find((f) => f.platform === platform)?.count ?? 0,
      views: sumGiven(out.map((p) => p.views)), likes: sumGiven(out.map((p) => p.likes)), comments: sumGiven(out.map((p) => p.comments)), shares: sumGiven(out.map((p) => p.shares)), reach: sumGiven(out.map((p) => p.reach)),
    };
  });
}
/** Completed on or before the deadline, as a share of everything completed; null when nothing was completed. */
export const onTimePercent = (row: { completed: number; onTime: number }) => (row.completed > 0 ? Math.round((row.onTime / row.completed) * 1000) / 10 : null);
export const WORK_COUNTS: { key: keyof WorkCounts; title: string }[] = [
  { key: "assigned", title: "Assigned" }, { key: "submitted", title: "Submitted" }, { key: "approved", title: "Approved" }, { key: "completed", title: "Completed" },
  { key: "onTime", title: "Completed on time" }, { key: "revisions", title: "Revisions asked" }, { key: "published", title: "Posts published" },
];
export const workKpis = (report: SocialWorkReport, keys: (keyof WorkCounts)[]): Kpi[] =>
  WORK_COUNTS.filter((item) => keys.includes(item.key)).map((item) => kpi(metric(item.key, item.title), report.totals[item.key], report.previousTotals[item.key]));
