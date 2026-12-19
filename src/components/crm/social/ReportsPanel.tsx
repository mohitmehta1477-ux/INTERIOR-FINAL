import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { socialWorkApi, type SocialAnalyticsRefresh, type SocialPlatformReport, type SocialReports } from "@/lib/crm/social";
import { platformName } from "./publish-text";
import { PlatformAnalytics } from "./PlatformAnalytics";
import { duration, label, onError, when } from "./shared";

const PERIOD_TEXT: Record<string, string> = { daily: "Today", weekly: "This week", monthly: "This month" };
const REASONS: Record<string, string> = {
  auth: "the saved access was rejected; ask the Super Admin to save fresh API settings",
  permission: "the account does not allow reading its figures",
  "rate-limit": "the platform is limiting requests right now",
  network: "the platform could not be reached",
  "credentials-unreadable": "the saved API settings could not be read; ask the Super Admin to save them again",
};
const figure = (value: number | null) => (value === null ? "—" : value.toLocaleString());
const turnaround = (minutes: number | null) => (minutes === null ? "—" : minutes < 90 ? `${minutes} min` : `${(minutes / 60).toFixed(1)} h`);

export function refreshMessage(result: SocialAnalyticsRefresh): string {
  if (!result.ready) return "Platform figures need the API settings and SOCIAL_CREDENTIALS_KEY on Hostinger first.";
  if (!result.platforms.length) return "No platform is connected yet. The Super Admin saves them in API settings.";
  return result.platforms.map((p) => `${platformName(p.platform)}: ${p.ok ? (p.skipped ? "already up to date" : `updated, ${p.listed ?? p.posts} post${(p.listed ?? p.posts) === 1 ? "" : "s"} read`) : (REASONS[p.reason ?? ""] ?? "the platform refused the request")}`).join(" · ");
}

function PlatformCard({ report, connected, canManage }: { report: SocialPlatformReport; connected: boolean; canManage: boolean }) {
  const rows: [string, number | null][] = [["Views", report.views], ["Reach", report.reach], ["Likes", report.likes], ["Comments", report.comments], ["Shares", report.shares]];
  return (
    <article className="grid gap-3 rounded-xl border bg-card p-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3"><h4 className="font-semibold">{platformName(report.platform)}</h4><span className="text-sm text-muted-foreground">{report.published} published · {report.scheduled} scheduled</span></div>
      {canManage && <p className="text-sm">{connected ? `Followers ${figure(report.followers)}${report.accountViews === null ? "" : ` · total views ${figure(report.accountViews)}`}${report.accountPosts === null ? "" : ` · ${figure(report.accountPosts)} posts on the account`}` : "Not connected"}</p>}
      <dl className="grid grid-cols-3 gap-2 text-sm sm:grid-cols-5">
        {rows.map(([title, value]) => <div key={title} className="rounded-md bg-muted px-2 py-1.5"><dt className="text-xs text-muted-foreground">{title}</dt><dd className="font-semibold">{figure(value)}</dd></div>)}
      </dl>
      <p className="text-xs text-muted-foreground">{report.measuredPosts ? `${report.measuredPosts} post${report.measuredPosts === 1 ? "" : "s"} measured · read ${when(report.fetchedAt)}` : "No post published from the CRM is measured yet."}</p>
    </article>
  );
}

function Summary({ data }: { data: SocialReports }) {
  return (
      <section className="grid gap-2" aria-label="Department summary">
        <h3 className="font-semibold">{data.canManage ? "Department summary" : "My summary"}</h3>
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[32rem] text-sm">
            <thead><tr className="border-b text-left text-muted-foreground"><th className="p-3 font-medium">Period</th><th className="p-3 font-medium">Assigned</th><th className="p-3 font-medium">Submitted</th><th className="p-3 font-medium">Approved</th><th className="p-3 font-medium">Published</th><th className="p-3 font-medium">Completed</th></tr></thead>
            <tbody>{data.summary.map((s) => <tr key={s.period} className="border-b last:border-0"><th scope="row" className="p-3 text-left font-medium">{PERIOD_TEXT[s.period] ?? label(s.period)}</th><td className="p-3">{s.assigned}</td><td className="p-3">{s.submitted}</td><td className="p-3">{s.approved}</td><td className="p-3">{s.published}</td><td className="p-3">{s.completed}</td></tr>)}</tbody>
          </table>
        </div>
      </section>
  );
}

function Productivity({ data }: { data: SocialReports }) {
  return (
      <section className="grid gap-2" aria-label="Timeline and productivity">
        <h3 className="font-semibold">Timeline & productivity</h3>
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[36rem] text-sm">
            <thead><tr className="border-b text-left text-muted-foreground"><th className="p-3 font-medium">Employee</th><th className="p-3 font-medium">Tasks</th><th className="p-3 font-medium">Completed</th><th className="p-3 font-medium">On time</th><th className="p-3 font-medium">Revisions</th><th className="p-3 font-medium">Time worked</th><th className="p-3 font-medium">Start → submit</th></tr></thead>
            <tbody>{data.productivity.map((p) => <tr key={p.id} className="border-b last:border-0"><th scope="row" className="p-3 text-left font-medium">{p.name}</th><td className="p-3">{p.tasks}</td><td className="p-3">{p.completed}</td><td className="p-3">{p.onTime}</td><td className="p-3">{p.revisions}</td><td className="p-3">{duration(p.trackedSeconds)}</td><td className="p-3">{turnaround(p.turnaroundMinutes)}</td></tr>)}</tbody>
          </table>
        </div>
        {!data.productivity.length && <p className="text-sm text-muted-foreground">No work assigned yet.</p>}
      </section>
  );
}

/** One report at a time: department summary, productivity, the figures read back from each platform, or approved and published content. */
export type ReportPart = "summary" | "productivity" | "platforms" | "content";

export function ReportsPanel({ show }: { show: ReportPart }) {
  const qc = useQueryClient();
  const reports = useQuery({ queryKey: ["social-reports"], queryFn: socialWorkApi.reports });
  const refresh = useMutation({
    mutationFn: socialWorkApi.refreshAnalytics,
    onSuccess: async (result) => { await Promise.all([qc.invalidateQueries({ queryKey: ["social-reports"] }), qc.invalidateQueries({ queryKey: ["social-analytics"] }), qc.invalidateQueries({ queryKey: ["social-insights"] })]); toast.message(refreshMessage(result)); },
    onError,
  });
  if (reports.isError) return <p role="alert" className="text-sm text-destructive">{reports.error.message}</p>;
  if (!reports.data) return <p className="loading-state text-sm text-muted-foreground">Loading reports…</p>;
  const data = reports.data;
  return (
    <div className="grid gap-6">
      {show === "summary" && <Summary data={data} />}
      {show === "productivity" && <Productivity data={data} />}
      {show === "platforms" && <section className="grid gap-3" aria-label="Platform report">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <h3 className="font-semibold">YouTube, Facebook & Instagram</h3>
          {data.canManage && <Button type="button" variant="outline" size="sm" disabled={refresh.isPending} onClick={() => refresh.mutate()}>{refresh.isPending ? "Reading…" : "Refresh figures"}</Button>}
        </div>
        <p className="text-sm text-muted-foreground">Figures are read from the platforms as they report them. A dash means the platform did not give that figure.</p>
        <div className="grid gap-3 lg:grid-cols-3">{data.platforms.map((p) => <PlatformCard key={p.platform} report={p} connected={data.connected.includes(p.platform)} canManage={data.canManage} />)}</div>
        {data.canManage && <PlatformAnalytics />}
      </section>}
      {show === "content" && <section className="grid gap-2" aria-label="Approved and published content">
        <h3 className="font-semibold">Approved & published content</h3>
        <ul className="grid gap-2">
          {data.content.map((c) => (
            <li key={c.id} className="grid gap-1 rounded-xl border bg-card p-4">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3"><p className="truncate font-medium">{c.title}</p><span className="shrink-0 text-sm text-muted-foreground">{label(c.status)}</span></div>
              <p className="truncate text-sm text-muted-foreground">{label(c.category)} · {c.assignee ?? "—"} · approved {when(c.approvedAt)}</p>
              {c.publications.map((p) => <p key={p.platform} className="text-sm">{platformName(p.platform)} · {label(p.status)} · {when(p.publishedAt ?? p.scheduledAt)} {p.url && <a href={p.url} target="_blank" rel="noreferrer" className="underline">Open post</a>}</p>)}
            </li>
          ))}
        </ul>
        {!data.content.length && <p className="text-sm text-muted-foreground">Nothing approved yet.</p>}
      </section>}
    </div>
  );
}
