import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { socialWorkApi } from "@/lib/crm/social";
import { formatDay, formatFigure, formatMoment, socialInsightsApi, sortRows, type InsightPlatform, type SocialInsights } from "@/lib/crm/social-insights";
import { downloadPdf, downloadWorkbook, exportName, insightPdf, insightSheets } from "@/lib/crm/social-insights-export";
import {
  VIEWS, contentSort, contentSplit, filterPosts, insightView, kindFilter, metricOf, metricsFor, overviewKpis, overviewSeries, platformComparison, platformKpis, sortValue, splitSeries, trendSeries,
  type InsightView, type PlatformView,
} from "@/lib/crm/social-insights-view";
import { refreshMessage } from "../ReportsPanel";
import { onError } from "../shared";
import { ContentTable, Performers } from "./ContentTable";
import { ComparisonChart, MetricSelect, OverviewChart, PLATFORM_COLORS, SPLIT_SERIES, SplitDonut, StackedDays, TrendChart, splitPoints } from "./charts";
import { useInsightFilters } from "./filters";
import { DateFilterBar, ExportButtons, Growth, KpiGrid } from "./parts";

const NAMES: Record<string, string> = { youtube: "YouTube", facebook: "Facebook", instagram: "Instagram" };
const REASONS: Record<string, string> = {
  auth: "the account's sign-in was rejected; the Super Admin presses Reconnect in API settings",
  permission: "the account does not allow reading its figures",
  "rate-limit": "the platform was limiting requests",
  network: "the platform could not be reached",
  "credentials-unreadable": "the saved API settings could not be read",
};

/** When each account's figures were last read, and what went wrong if the latest reading failed. */
function SyncStatus({ platforms }: { platforms: InsightPlatform[] }) {
  return (
    <ul className="grid gap-2 sm:grid-cols-3" aria-label="Last sync">
      {platforms.map((p) => {
        const read = formatMoment(p.lastSuccessAt), tried = formatMoment(p.lastAttemptAt);
        const failed = p.connected && p.lastError !== null;
        return (
          <li key={p.platform} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 rounded-lg border bg-card px-3 py-2 text-sm">
            <span className={`mt-1.5 size-2 rounded-full ${!p.connected ? "bg-muted-foreground/40" : failed ? "bg-destructive" : read ? "bg-(--ink-mint)" : "bg-(--ink-amber)"}`} aria-hidden />
            <span className="grid min-w-0">
              <span className="font-medium">{NAMES[p.platform] ?? p.platform}</span>
              <span className="text-xs text-muted-foreground">{!p.connected ? "Not connected" : read ? `Last synced ${read}` : "Not synced yet"}</span>
              {failed && <span className="text-xs text-destructive">Latest try{tried ? ` (${tried})` : ""} failed: {REASONS[p.lastError ?? ""] ?? "the platform refused the request"}.</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function PlatformTable({ data }: { data: SocialInsights }) {
  const rows = platformComparison(data.platforms, "views");
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full min-w-[40rem] text-sm">
        <thead><tr className="border-b text-left text-muted-foreground"><th scope="col" className="p-3 font-medium">Platform</th><th scope="col" className="p-3 text-right font-medium">Audience</th><th scope="col" className="p-3 text-right font-medium">Views</th><th scope="col" className="p-3 text-right font-medium">Days before</th><th scope="col" className="p-3 font-medium">Change</th><th scope="col" className="p-3 text-right font-medium">Days reported</th></tr></thead>
        <tbody>{data.platforms.map((p) => {
          const row = rows.find((item) => item.platform === p.platform);
          return (
            <tr key={p.platform} className="border-b last:border-0">
              <th scope="row" className="text-sm normal-case tracking-normal text-foreground p-3 text-left font-medium"><span className="inline-flex items-center gap-2"><i className="size-2 rounded-full" style={{ background: PLATFORM_COLORS[p.platform] }} />{NAMES[p.platform] ?? p.platform}</span></th>
              <td className="numeral p-3 text-right font-normal">{formatFigure(p.followers)}</td><td className="numeral p-3 text-right">{formatFigure(row?.current)}</td><td className="numeral p-3 text-right font-normal">{formatFigure(row?.previous)}</td>
              <td className="p-3"><Growth value={row?.growth ?? null} /></td><td className="numeral p-3 text-right font-normal">{p.current.daysReported} of {data.days}</td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}

function ShortsSplit({ data, youtube }: { data: SocialInsights; youtube: InsightPlatform }) {
  const rows = contentSplit(youtube, data.posts, data);
  return (
    <section className="grid gap-3" aria-label="Shorts versus long-form">
      <h4 className="font-semibold">Shorts versus long-form</h4>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full min-w-[44rem] text-sm">
          <thead><tr className="border-b text-muted-foreground"><th scope="col" className="p-3 text-left font-medium">Kind</th>{["Views", "Share of views", "Watch time", "Likes", "Comments", "Shares", "Published in these days"].map((title) => <th key={title} scope="col" className="p-3 text-right font-medium">{title}</th>)}</tr></thead>
          <tbody>{rows.map((row) => (
            <tr key={row.key} className="border-b last:border-0">
              <th scope="row" className="text-sm normal-case tracking-normal text-foreground p-3 text-left font-medium">{row.title}</th>
              <td className="numeral p-3 text-right">{formatFigure(row.views)}</td><td className="numeral p-3 text-right font-normal">{formatFigure(row.share, "percent")}</td><td className="numeral p-3 text-right font-normal">{formatFigure(row.watchMinutes, "minutes")}</td>
              <td className="numeral p-3 text-right font-normal">{formatFigure(row.likes)}</td><td className="numeral p-3 text-right font-normal">{formatFigure(row.comments)}</td><td className="numeral p-3 text-right font-normal">{formatFigure(row.shares)}</td><td className="numeral p-3 text-right font-normal">{formatFigure(row.published)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_1.6fr]">
        <SplitDonut rows={rows} />
        <StackedDays title="Views by day and kind" points={splitPoints(splitSeries(youtube))} series={SPLIT_SERIES} />
      </div>
    </section>
  );
}

const SECOND_CHART: Record<PlatformView, { title: string; series: { key: string; name: string; color: string }[] }> = {
  youtube: { title: "Likes, comments and shares by day", series: [{ key: "likes", name: "Likes", color: "var(--chart-1)" }, { key: "comments", name: "Comments", color: "var(--chart-3)" }, { key: "shares", name: "Shares", color: "var(--chart-2)" }] },
  instagram: { title: "Likes, comments and shares by day", series: [{ key: "likes", name: "Likes", color: "var(--chart-1)" }, { key: "comments", name: "Comments", color: "var(--chart-3)" }, { key: "shares", name: "Shares", color: "var(--chart-2)" }] },
  facebook: { title: "Followers gained and lost by day", series: [{ key: "followers_gained", name: "Gained", color: "var(--chart-2)" }, { key: "followers_lost", name: "Lost", color: "var(--chart-5)" }] },
};

function PlatformBody({ data, view, metricKey, onMetric }: { data: SocialInsights; view: PlatformView; metricKey: string | undefined; onMetric: (key: string) => void }) {
  const platform = data.platforms.find((p) => p.platform === view);
  if (!platform) return <p className="empty-state">No figures for {NAMES[view]} yet.</p>;
  const metric = metricOf(view, metricKey), second = SECOND_CHART[view];
  const days = platform.daily.map((d): Record<string, string | number | null> => ({ label: formatDay(d.day, false), ...Object.fromEntries(second.series.map((s) => [s.key, d.figures[s.key] ?? null])) }));
  return (
    <>
      {!platform.connected && <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">{NAMES[view]} is not connected, so nothing new is being read. The Super Admin connects it under API settings.</p>}
      <KpiGrid cards={platformKpis(platform, view)} label={`${NAMES[view]} figures`} />
      <p className="text-xs text-muted-foreground">{NAMES[view]} reported {platform.current.daysReported} of {data.days} days. N/A means the platform did not report that figure.</p>
      <div className="grid gap-4 lg:grid-cols-2">
        <TrendChart points={trendSeries(platform, metric.key)} metric={metric} color={PLATFORM_COLORS[view] ?? "var(--primary)"} action={<MetricSelect label="Figure shown" metrics={metricsFor(view)} value={metric.key} onChange={onMetric} />} />
        <StackedDays title={second.title} points={days} series={second.series} />
      </div>
      {view === "youtube" && <ShortsSplit data={data} youtube={platform} />}
    </>
  );
}

function OverviewBody({ data, metricKey, onMetric }: { data: SocialInsights; metricKey: string | undefined; onMetric: (key: string) => void }) {
  const metric = metricOf("overview", metricKey);
  return (
    <>
      <KpiGrid cards={overviewKpis(data)} label="Figures across platforms" />
      <p className="text-xs text-muted-foreground">Totals add the platforms that reported the figure. N/A means no platform reported it.</p>
      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <OverviewChart points={overviewSeries(data.platforms, metric.key)} metric={metric} action={<MetricSelect label="Figure shown" metrics={metricsFor("overview")} value={metric.key} onChange={onMetric} />} />
        <ComparisonChart rows={platformComparison(data.platforms, metric.key)} metric={metric} />
      </div>
      <PlatformTable data={data} />
    </>
  );
}

const isPlatform = (view: InsightView): view is PlatformView => view !== "overview";

/** Account analytics for the chosen days: an Overview and one tab per platform, with cards, charts, the content list and files to download.
 * Head, Manager and Super Admin only; the server refuses everyone else. */
export function AnalyticsDashboard() {
  const qc = useQueryClient();
  const filters = useInsightFilters();
  const { search, range, set } = filters;
  const view = insightView(search.view);
  const insights = useQuery({ queryKey: ["social-insights", range.from, range.to], queryFn: () => socialInsightsApi.insights(range), placeholderData: keepPreviousData });
  const refresh = useMutation({
    mutationFn: socialWorkApi.refreshAnalytics,
    onSuccess: async (result) => { await Promise.all([qc.invalidateQueries({ queryKey: ["social-insights"] }), qc.invalidateQueries({ queryKey: ["social-reports"] }), qc.invalidateQueries({ queryKey: ["social-analytics"] })]); toast.message(refreshMessage(result)); },
    onError,
  });
  const data = insights.data;
  const filter = { view, kind: kindFilter(search.kind), only: search.only === "1", q: search.q ?? "", range };
  const listed = data ? filterPosts(data.posts, filter, false) : [];
  const rows = data ? sortRows(filterPosts(data.posts, filter), sortValue(contentSort(search.sort)), search.dir !== "asc") : [];
  const coverage = data?.videoCoverage;
  const periodNote = view !== "youtube" ? "Views, likes, comments, shares and reach are each post's totals since it was published."
    : coverage && !coverage.complete ? `"In these days" figures are what each video earned in the chosen days (${coverage.readDays} of ${coverage.reportedDays} reported days read so far); N/A where YouTube has not been read for a video. The other columns are totals since publishing.`
      : `"In these days" figures are what each video earned in the chosen days; the other columns are totals since publishing.`;
  const ready = data?.ready === true;
  const prefix = `social-analytics-${view}`;
  return (
    <section className="grid gap-5" aria-label="Analytics dashboard">
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold">Analytics dashboard</h3>
          <p className="text-sm text-muted-foreground">Figures exactly as YouTube, Facebook and Instagram report them for the chosen days, compared with the equally long period before.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={refresh.isPending} onClick={() => refresh.mutate()}><RefreshCw className={`size-4 ${refresh.isPending ? "animate-spin" : ""}`} aria-hidden />{refresh.isPending ? "Reading…" : "Refresh figures"}</Button>
          <ExportButtons disabled={!ready} onExcel={async () => { if (data) await downloadWorkbook(insightSheets(data, view, rows), exportName(prefix, data, "xlsx")); }} onPdf={async () => { if (data) await downloadPdf(insightPdf(data, view, rows), exportName(prefix, data, "pdf")); }} />
        </div>
      </div>
      {ready && data && <SyncStatus platforms={data.platforms} />}
      <DateFilterBar filters={filters} previous={data?.previous ?? null} />
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Platform">
        {VIEWS.map(([key, title]) => <button type="button" key={key} role="tab" aria-selected={view === key} className={view === key ? "pill pill-active" : "pill"} onClick={() => set({ view: key === "overview" ? "" : key, metric: "", page: "", sort: "", dir: "" })}>{title}</button>)}
      </div>
      {insights.isError && <p role="alert" className="text-sm text-destructive">{insights.error.message}</p>}
      {!data && !insights.isError && <p className="loading-state text-sm text-muted-foreground">Loading analytics…</p>}
      {data && !data.ready && <p className="empty-state">The analytics dashboard needs the latest database file (all-additive-tables.sql) imported on Hostinger first.</p>}
      {ready && data && (
        <div className={`grid gap-5 transition-opacity ${insights.isPlaceholderData ? "opacity-60" : ""}`} role="tabpanel" aria-label={VIEWS.find(([key]) => key === view)?.[1] ?? "Overview"} aria-busy={insights.isPlaceholderData}>
          {isPlatform(view) ? <PlatformBody data={data} view={view} metricKey={search.metric} onMetric={(key) => set({ metric: key })} /> : <OverviewBody data={data} metricKey={search.metric} onMetric={(key) => set({ metric: key })} />}
          <h4 className="font-semibold">Top and lowest performers</h4>
          <Performers posts={listed} view={view} />
          <h4 className="font-semibold">Content</h4>
          <ContentTable rows={rows} total={data.posts.length} view={view} filters={filters} periodNote={periodNote} />
        </div>
      )}
    </section>
  );
}
