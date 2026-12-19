import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { formatFigure, formatMoment, pageOf, socialInsightsApi, sortRows, sumGiven, type SocialWorkReport, type WorkEmployee, type WorkPublication } from "@/lib/crm/social-insights";
import { downloadPdf, downloadWorkbook, exportName, workPdf, workSheets, type WorkPart } from "@/lib/crm/social-insights-export";
import { onTimePercent, workByPlatform, workKpis, type Kpi } from "@/lib/crm/social-insights-view";
import { duration, label } from "../shared";
import { StackedDays } from "./charts";
import { useInsightFilters } from "./filters";
import { DateFilterBar, ExportButtons, KpiGrid, Pager, SortHeader } from "./parts";

const NAMES: Record<string, string> = { youtube: "YouTube", facebook: "Facebook", instagram: "Instagram" };
const name = (platform: string) => NAMES[platform] ?? platform;
const PAGE_SIZE = 10;
const cell = "numeral p-3 text-right font-normal";
const noted = (key: string, title: string, value: number | null, note: string): Kpi => ({ key, title, value, previous: null, growth: null, format: "number", note });

function useWorkReport() {
  const filters = useInsightFilters();
  const { range } = filters;
  const report = useQuery({ queryKey: ["social-work-report", range.from, range.to], queryFn: () => socialInsightsApi.work(range), placeholderData: keepPreviousData });
  return { filters, report };
}

function ReportFrame({ title, about, part, state, children }: { title: string; about: string; part: WorkPart; state: ReturnType<typeof useWorkReport>; children: (report: SocialWorkReport) => React.ReactNode }) {
  const { filters, report } = state, data = report.data;
  const prefix = part === "publishing" ? "publishing-report" : "employee-report";
  return (
    <section className="grid gap-5" aria-label={title}>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
        <div className="min-w-0"><h3 className="text-lg font-semibold">{title}</h3><p className="text-sm text-muted-foreground">{about}</p></div>
        <ExportButtons disabled={!data} onExcel={async () => { if (data) await downloadWorkbook(workSheets(data, part), exportName(prefix, data, "xlsx")); }} onPdf={async () => { if (data) await downloadPdf(workPdf(data, part), exportName(prefix, data, "pdf")); }} />
      </div>
      <DateFilterBar filters={filters} previous={data?.previous ?? null} />
      {report.isError && <p role="alert" className="text-sm text-destructive">{report.error.message}</p>}
      {!data && !report.isError && <p className="loading-state text-sm text-muted-foreground">Loading the report…</p>}
      {data && <div className={`grid gap-5 transition-opacity ${report.isPlaceholderData ? "opacity-60" : ""}`} aria-busy={report.isPlaceholderData}>{children(data)}</div>}
    </section>
  );
}

const POST_SORTS: Record<string, (p: WorkPublication) => number | string | null> = {
  when: (p) => p.publishedAt ?? p.scheduledAt, title: (p) => p.title, platform: (p) => name(p.platform), status: (p) => p.status, employee: (p) => p.assignee,
  views: (p) => p.views, likes: (p) => p.likes, comments: (p) => p.comments, shares: (p) => p.shares, reach: (p) => p.reach,
};

function PublishingBody({ report, filters }: { report: SocialWorkReport; filters: ReturnType<typeof useInsightFilters> }) {
  const { search, set } = filters;
  const platforms = workByPlatform(report), out = report.publications.filter((p) => p.status === "published");
  const cards: Kpi[] = [
    ...workKpis(report, ["published"]),
    noted("scheduled", "Scheduled", report.publications.filter((p) => p.status === "scheduled").length, "Waiting to go out in these days"),
    noted("failed", "Posts that failed", report.failed.reduce((sum, f) => sum + f.count, 0), "Automatic posts that did not go out"),
    noted("views", "Views on published posts", sumGiven(out.map((p) => p.views)), "Totals since publishing, as last read"),
  ];
  const sort = typeof search.sort === "string" && Object.hasOwn(POST_SORTS, search.sort) ? search.sort : "when", descending = search.dir !== "asc";
  const words = (search.q ?? "").trim().toLowerCase();
  const rows = sortRows(report.publications.filter((p) => !words || p.title.toLowerCase().includes(words) || (p.assignee ?? "").toLowerCase().includes(words)), POST_SORTS[sort] ?? ((p) => p.publishedAt), descending);
  const paged = pageOf(rows, Number(search.page ?? 1) - 1 || 0, PAGE_SIZE);
  const head = { sort, descending, onSort: (key: string, down: boolean) => set({ sort: key === "when" ? "" : key, dir: down ? "" : "asc", page: "" }) };
  return (
    <>
      <KpiGrid cards={cards} label="Publishing figures" />
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full min-w-[40rem] text-sm">
            <thead><tr className="border-b text-muted-foreground"><th scope="col" className="p-3 text-left font-medium">Platform</th>{["Published", "Scheduled", "Failed", "Views", "Likes", "Comments", "Shares", "Reach"].map((title) => <th key={title} scope="col" className="p-3 text-right font-medium">{title}</th>)}</tr></thead>
            <tbody>{platforms.map((row) => (
              <tr key={row.platform} className="border-b last:border-0">
                <th scope="row" className="text-sm normal-case tracking-normal text-foreground p-3 text-left font-medium">{name(row.platform)}</th><td className="numeral p-3 text-right">{row.published}</td><td className={cell}>{row.scheduled}</td><td className={cell}>{row.failed}</td>
                <td className={cell}>{formatFigure(row.views)}</td><td className={cell}>{formatFigure(row.likes)}</td><td className={cell}>{formatFigure(row.comments)}</td><td className={cell}>{formatFigure(row.shares)}</td><td className={cell}>{formatFigure(row.reach)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <StackedDays title="Posts by platform" points={platforms.map((row) => ({ label: name(row.platform), published: row.published, scheduled: row.scheduled, failed: row.failed }))}
          series={[{ key: "published", name: "Published", color: "var(--chart-2)" }, { key: "scheduled", name: "Scheduled", color: "var(--chart-3)" }, { key: "failed", name: "Failed", color: "var(--chart-5)" }]} />
      </div>
      <label className="grid max-w-md gap-1 text-sm font-medium">Search task or employee
        <span className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden /><Input type="search" className="pl-9" placeholder="Type part of a title or a name" value={search.q ?? ""} onChange={(e) => set({ q: e.target.value, page: "" })} /></span>
      </label>
      {rows.length ? (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full min-w-[62rem] text-sm">
            <thead><tr className="border-b text-muted-foreground">
              <SortHeader name="title" title="Task" right={false} {...head} /><SortHeader name="platform" title="Platform" right={false} {...head} /><SortHeader name="status" title="Status" right={false} {...head} /><SortHeader name="when" title="Published / scheduled" right={false} {...head} /><SortHeader name="employee" title="Employee" right={false} {...head} />
              <SortHeader name="views" title="Views" {...head} /><SortHeader name="likes" title="Likes" {...head} /><SortHeader name="comments" title="Comments" {...head} /><SortHeader name="shares" title="Shares" {...head} /><SortHeader name="reach" title="Reach" {...head} />
            </tr></thead>
            <tbody>{paged.rows.map((p) => (
              <tr key={`${p.taskId}:${p.platform}`} className="border-b last:border-0">
                <th scope="row" className="text-sm normal-case tracking-normal text-foreground max-w-[18rem] p-3 text-left font-medium"><span className="block truncate">{p.url ? <a href={p.url} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">{p.title}</a> : p.title}</span><span className="text-xs font-normal text-muted-foreground">{label(p.category)}{p.readAt ? ` · figures read ${formatMoment(p.readAt)}` : ""}</span></th>
                <td className="p-3">{name(p.platform)}</td><td className="p-3">{label(p.status)}</td><td className="whitespace-nowrap p-3">{formatMoment(p.publishedAt ?? p.scheduledAt) ?? "—"}</td><td className="p-3">{p.assignee ?? "—"}</td>
                <td className={cell}>{formatFigure(p.views)}</td><td className={cell}>{formatFigure(p.likes)}</td><td className={cell}>{formatFigure(p.comments)}</td><td className={cell}>{formatFigure(p.shares)}</td><td className={cell}>{formatFigure(p.reach)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <p className="empty-state">{report.publications.length ? "No post matches this search." : "No post was published or scheduled in these days."}</p>}
      {rows.length > 0 && <Pager page={paged.page} pages={paged.pages} total={rows.length} noun="post" onPage={(page) => set({ page: page === 0 ? "" : String(page + 1) })} />}
    </>
  );
}

const EMPLOYEE_SORTS: Record<string, (e: WorkEmployee) => number | string | null> = {
  name: (e) => e.name, assigned: (e) => e.assigned, submitted: (e) => e.submitted, approved: (e) => e.approved, completed: (e) => e.completed, onTime: (e) => onTimePercent(e), revisions: (e) => e.revisions,
  published: (e) => e.published, views: (e) => e.views, likes: (e) => e.likes, comments: (e) => e.comments, shares: (e) => e.shares, time: (e) => e.trackedSeconds,
};

function EmployeeBody({ report, filters }: { report: SocialWorkReport; filters: ReturnType<typeof useInsightFilters> }) {
  const { search, set } = filters;
  const sort = typeof search.sort === "string" && Object.hasOwn(EMPLOYEE_SORTS, search.sort) ? search.sort : "name", descending = search.sort ? search.dir !== "asc" : false;
  const rows = sortRows(report.employees, EMPLOYEE_SORTS[sort] ?? ((e) => e.name), descending);
  const head = { sort, descending, onSort: (key: string, down: boolean) => set({ sort: key, dir: down ? "" : "asc" }) };
  return (
    <>
      <KpiGrid cards={workKpis(report, ["assigned", "submitted", "approved", "completed", "onTime", "revisions", "published"])} label="Work figures" />
      {report.canManage && rows.length > 1 && (
        <StackedDays title="Work per employee" hint="Approved, completed and published in these days" points={rows.map((e) => ({ label: e.name, approved: e.approved, completed: e.completed, published: e.published }))}
          series={[{ key: "approved", name: "Approved", color: "var(--chart-1)" }, { key: "completed", name: "Completed", color: "var(--chart-2)" }, { key: "published", name: "Published", color: "var(--chart-4)" }]} />
      )}
      {rows.length ? (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full min-w-[68rem] text-sm">
            <thead><tr className="border-b text-muted-foreground">
              <SortHeader name="name" title="Employee" right={false} {...head} /><SortHeader name="assigned" title="Assigned" {...head} /><SortHeader name="submitted" title="Submitted" {...head} /><SortHeader name="approved" title="Approved" {...head} /><SortHeader name="completed" title="Completed" {...head} />
              <SortHeader name="onTime" title="On time" {...head} /><SortHeader name="revisions" title="Revisions" {...head} /><SortHeader name="published" title="Published" {...head} /><SortHeader name="views" title="Views" {...head} /><SortHeader name="likes" title="Likes" {...head} />
              <SortHeader name="comments" title="Comments" {...head} /><SortHeader name="shares" title="Shares" {...head} /><SortHeader name="time" title="Time worked" {...head} />
            </tr></thead>
            <tbody>{rows.map((e) => (
              <tr key={e.id} className="border-b last:border-0">
                <th scope="row" className="text-sm normal-case tracking-normal text-foreground p-3 text-left font-medium">{e.name}</th><td className={cell}>{e.assigned}</td><td className={cell}>{e.submitted}</td><td className={cell}>{e.approved}</td><td className="numeral p-3 text-right">{e.completed}</td>
                <td className={cell}>{formatFigure(onTimePercent(e), "percent")}</td><td className={cell}>{e.revisions}</td><td className={cell}>{e.published}</td><td className={cell}>{formatFigure(e.views)}</td><td className={cell}>{formatFigure(e.likes)}</td>
                <td className={cell}>{formatFigure(e.comments)}</td><td className={cell}>{formatFigure(e.shares)}</td><td className={cell}>{duration(e.trackedSeconds)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <p className="empty-state">No work was assigned, submitted, approved or completed in these days.</p>}
      <p className="text-xs text-muted-foreground">On time is the share of completed work finished by its deadline. Views, likes, comments and shares are the totals of each person's published posts as last read; N/A means none was read.</p>
    </>
  );
}

/** What went out from the CRM in the chosen days, per platform and post. A Manager sees their reporting line, the Head the department. */
export function PublishingReport() {
  const state = useWorkReport();
  return <ReportFrame title="Publishing report" about="Posts published or scheduled from the CRM in the chosen days, with the figures read back from each platform." part="publishing" state={state}>{(report) => <PublishingBody report={report} filters={state.filters} />}</ReportFrame>;
}

/** Each person's work in the chosen days. An employee sees only their own row; the server decides who is listed. */
export function EmployeeReport() {
  const state = useWorkReport();
  return <ReportFrame title={state.report.data && !state.report.data.canManage ? "My work report" : "Employee report"} about="Work assigned, submitted, approved and completed in the chosen days, compared with the equally long period before." part="employees" state={state}>{(report) => <EmployeeBody report={report} filters={state.filters} />}</ReportFrame>;
}
