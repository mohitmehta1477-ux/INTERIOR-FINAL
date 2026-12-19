import { getRouteApi } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { socialWorkApi, type SocialAnalytics } from "@/lib/crm/social";
import { PLATFORM_NAMES, platformName } from "./publish-text";
import { field, select } from "./shared";

const route = getRouteApi("/_authenticated/social-media");
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const figure = (value: number | null) => (value === null ? "—" : value.toLocaleString());
const signed = (value: number | null) => (value === null ? "—" : `${value > 0 ? "+" : ""}${value.toLocaleString()}`);
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }) : "—");
const COLUMNS = ["Views", "Reach", "Likes", "Comments", "Shares"];

function Accounts({ data }: { data: SocialAnalytics }) {
  return (
    <div className="overflow-x-auto rounded-xl border">
      <table className="w-full min-w-[46rem] text-sm">
        <thead><tr className="border-b text-left text-muted-foreground"><th className="p-3 font-medium">Account</th><th className="p-3 font-medium">Followers / subscribers</th><th className="p-3 font-medium">Growth</th><th className="p-3 font-medium">Posts</th>{COLUMNS.map((c) => <th key={c} className="p-3 font-medium">{c}</th>)}</tr></thead>
        <tbody>{data.platforms.map((p) => (
          <tr key={p.platform} className="border-b last:border-0">
            <th scope="row" className="p-3 text-left font-medium">{platformName(p.platform)}</th><td className="p-3">{figure(p.followers)}</td>
            <td className="p-3">{signed(p.growth)}{p.growthSince && <span className="text-muted-foreground"> since {day(`${p.growthSince}T00:00:00+05:30`)}</span>}</td>
            <td className="p-3">{p.posts}</td><td className="p-3">{figure(p.views)}</td><td className="p-3">{figure(p.reach)}</td><td className="p-3">{figure(p.likes)}</td><td className="p-3">{figure(p.comments)}</td><td className="p-3">{figure(p.shares)}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function Posts({ data }: { data: SocialAnalytics }) {
  if (!data.posts.length) return <p className="text-sm text-muted-foreground">No post was read for these days. Press Refresh figures after connecting an account; the latest 25 posts of each account are read.</p>;
  return (
    <div className="overflow-x-auto rounded-xl border">
      <table className="w-full min-w-[52rem] text-sm">
        <thead><tr className="border-b text-left text-muted-foreground"><th className="p-3 font-medium">Post</th><th className="p-3 font-medium">Platform</th><th className="p-3 font-medium">Published</th>{COLUMNS.map((c) => <th key={c} className="p-3 font-medium">{c}</th>)}</tr></thead>
        <tbody>{data.posts.map((p) => (
          <tr key={`${p.platform}:${p.id}`} className="border-b last:border-0">
            <th scope="row" className="max-w-[18rem] p-3 text-left font-medium">
              <span className="block truncate">{p.url ? <a href={p.url} target="_blank" rel="noreferrer" className="underline">{p.title || "Untitled post"}</a> : (p.title || "Untitled post")}</span>
              {p.fromCrm && <span className="text-xs font-normal text-muted-foreground">Published from the CRM</span>}
            </th>
            <td className="p-3">{platformName(p.platform)}</td><td className="p-3">{day(p.publishedAt)}</td>
            <td className="p-3">{figure(p.views)}</td><td className="p-3">{figure(p.reach)}</td><td className="p-3">{figure(p.likes)}</td><td className="p-3">{figure(p.comments)}</td><td className="p-3">{figure(p.shares)}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

/** Account and post figures read from the platforms, for every post on the connected accounts, with platform and date filters kept in the address. */
export function PlatformAnalytics() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const platform = search.platform && search.platform in PLATFORM_NAMES ? search.platform : "all";
  const from = search.from && DAY.test(search.from) ? search.from : "", to = search.to && DAY.test(search.to) ? search.to : "";
  const analytics = useQuery({ queryKey: ["social-analytics", platform, from, to], queryFn: () => socialWorkApi.analytics({ platform, ...(from ? { from } : {}), ...(to ? { to } : {}) }) });
  const set = (name: "platform" | "from" | "to", value: string) => void navigate({ to: ".", search: (prev) => ({ ...prev, [name]: value || undefined }), replace: true, resetScroll: false });
  const data = analytics.data;
  return (
    <section className="grid gap-3" aria-label="Account and post analytics">
      <h3 className="font-semibold">Account & post analytics</h3>
      <p className="text-sm text-muted-foreground">Every post on the connected accounts, including posts made outside the CRM. Figures are each post's totals as the platform reports them; growth compares the daily follower readings, so it starts from the first day the CRM read the account.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={field}>Platform<select className={select} value={platform} onChange={(e) => set("platform", e.target.value === "all" ? "" : e.target.value)}><option value="all">All platforms</option>{Object.entries(PLATFORM_NAMES).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
        <label className={field}>Published from<Input type="date" value={data?.from ?? from} max={data?.to ?? to} onChange={(e) => set("from", e.target.value)} /></label>
        <label className={field}>Published to<Input type="date" value={data?.to ?? to} min={data?.from ?? from} onChange={(e) => set("to", e.target.value)} /></label>
      </div>
      {analytics.isError && <p role="alert" className="text-sm text-destructive">{analytics.error.message}</p>}
      {!data && !analytics.isError && <p className="loading-state text-sm text-muted-foreground">Loading analytics…</p>}
      {data && !data.ready && <p className="text-sm text-muted-foreground">Analytics need the latest database file imported on Hostinger first.</p>}
      {data?.ready && <><Accounts data={data} /><Posts data={data} /></>}
    </section>
  );
}
