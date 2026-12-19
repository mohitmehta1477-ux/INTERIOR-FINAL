import { useState } from "react";
import { ImageOff, Search, TrendingDown, TrendingUp } from "lucide-react";
import { Input } from "@/components/ui/input";
import { clock, formatDay, formatFigure, NA, pageOf, performers, type InsightPost } from "@/lib/crm/social-insights";
import { KIND_FILTERS, contentSort, kindFilter, kindName, performanceMeasure, type InsightView } from "@/lib/crm/social-insights-view";
import type { useInsightFilters } from "./filters";
import { Pager, SortHeader } from "./parts";

const NAMES: Record<string, string> = { youtube: "YouTube", facebook: "Facebook", instagram: "Instagram" };
export const PAGE_SIZE = 10;
const select = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

/** The post's picture as the platform gives it; a picture that no longer loads leaves a plain placeholder. */
function Thumb({ post }: { post: InsightPost }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="grid h-10 w-[4.5rem] shrink-0 place-items-center overflow-hidden rounded-md bg-muted text-muted-foreground">
      {post.thumbnail && !failed ? <img src={post.thumbnail} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="h-full w-full object-cover" onError={() => setFailed(true)} /> : <ImageOff className="size-4" aria-hidden />}
    </span>
  );
}

function Title({ post }: { post: InsightPost }) {
  const title = post.title || "Untitled post";
  return (
    <span className="grid min-w-0 gap-0.5">
      {post.url ? <a href={post.url} target="_blank" rel="noreferrer" className="truncate font-medium underline-offset-2 hover:underline">{title}</a> : <span className="truncate font-medium">{title}</span>}
      <span className="flex flex-wrap gap-1.5 text-xs font-normal text-muted-foreground">
        <span className="rounded-full bg-secondary px-2 py-0.5">{kindName(post.kind)}</span>
        {post.fromCrm && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-primary">From the CRM</span>}
      </span>
    </span>
  );
}

function PerformerList({ title, icon: Icon, posts, value, empty }: { title: string; icon: typeof TrendingUp; posts: InsightPost[]; value: (post: InsightPost) => number | null; empty: string }) {
  return (
    <section className="panel grid content-start gap-3 p-5" aria-label={title}>
      <h4 className="flex items-center gap-2 font-semibold"><Icon className="size-4 text-primary" aria-hidden />{title}</h4>
      {posts.length ? (
        <ol className="grid gap-2">
          {posts.map((post, i) => (
            <li key={`${post.platform}:${post.id}`} className="grid grid-cols-[1.25rem_auto_minmax(0,1fr)_auto] items-center gap-3 text-sm">
              <span className="numeral text-muted-foreground">{i + 1}</span><Thumb post={post} />
              <span className="grid min-w-0"><span className="truncate font-medium">{post.title || "Untitled post"}</span><span className="truncate text-xs text-muted-foreground">{NAMES[post.platform] ?? post.platform} · {formatDay(post.publishedDay)}</span></span>
              <span className="numeral">{formatFigure(value(post))}</span>
            </li>
          ))}
        </ol>
      ) : <p className="text-sm text-muted-foreground">{empty}</p>}
    </section>
  );
}

/** The five best and the five weakest posts of the list below, by views. A post without a views figure is not ranked. */
export function Performers({ posts, view }: { posts: InsightPost[]; view: InsightView }) {
  const measure = performanceMeasure(view, posts), { top, lowest } = performers(posts, measure.value);
  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">Ranked by: {measure.title.toLowerCase()}.</p>
      <div className="grid gap-4 lg:grid-cols-2">
        <PerformerList title="Top performers" icon={TrendingUp} posts={top} value={measure.value} empty="No post with a views figure yet." />
        <PerformerList title="Lowest performers" icon={TrendingDown} posts={lowest} value={measure.value} empty={top.length ? "Not enough posts to list a second group." : "No post with a views figure yet."} />
      </div>
    </div>
  );
}

/** Every post read from the connected accounts, with search, kind, sorting and pages kept in the address. `rows` is already filtered and sorted. */
export function ContentTable({ rows, total, view, filters, periodNote }: { rows: InsightPost[]; total: number; view: InsightView; filters: ReturnType<typeof useInsightFilters>; periodNote: string | null }) {
  const { search, set } = filters;
  const sort = contentSort(search.sort), descending = search.dir !== "asc";
  const paged = pageOf(rows, Number(search.page ?? 1) - 1 || 0, PAGE_SIZE);
  const onSort = (name: string, down: boolean) => set({ sort: name === "published" ? "" : name, dir: down ? "" : "asc", page: "" });
  const head = { sort, descending, onSort };
  const youtube = view === "youtube";
  return (
    <section className="grid gap-3" aria-label="Content">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem_auto] sm:items-end">
        <label className="grid gap-1 text-sm font-medium">Search titles
          <span className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden /><Input type="search" className="pl-9" placeholder="Type part of a title" value={search.q ?? ""} onChange={(e) => set({ q: e.target.value, page: "" })} /></span>
        </label>
        <label className="grid gap-1 text-sm font-medium">Kind<select className={select} value={kindFilter(search.kind)} onChange={(e) => set({ kind: e.target.value === "all" ? "" : e.target.value, page: "" })}>{KIND_FILTERS.map(([key, title]) => <option key={key} value={key}>{title}</option>)}</select></label>
        <label className="flex h-10 items-center gap-2 text-sm font-medium"><input type="checkbox" className="size-4 accent-(--primary)" checked={search.only === "1"} onChange={(e) => set({ only: e.target.checked ? "1" : "", page: "" })} />Published in these days only</label>
      </div>
      {periodNote && <p className="text-xs text-muted-foreground">{periodNote}</p>}
      {rows.length ? (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className={`w-full text-sm ${youtube ? "min-w-[72rem]" : "min-w-[64rem]"}`}>
            <thead>
              <tr className="border-b text-muted-foreground">
                <SortHeader name="title" title="Content" right={false} {...head} />
                {!youtube && view === "overview" && <th scope="col" className="p-3 text-left font-medium">Platform</th>}
                <SortHeader name="published" title="Published" right={false} {...head} />
                <SortHeader name="length" title="Length" {...head} />
                {youtube && <><SortHeader name="periodViews" title="Views in these days" {...head} /><SortHeader name="watch" title="Watch time in these days" {...head} /></>}
                <SortHeader name="views" title="Views" {...head} /><SortHeader name="likes" title="Likes" {...head} /><SortHeader name="comments" title="Comments" {...head} /><SortHeader name="shares" title="Shares" {...head} />
                {!youtube && <SortHeader name="reach" title="Reach" {...head} />}
              </tr>
            </thead>
            <tbody>
              {paged.rows.map((post) => (
                <tr key={`${post.platform}:${post.id}`} className="border-b last:border-0">
                  <th scope="row" className="text-sm normal-case tracking-normal text-foreground w-[20rem] min-w-[16rem] max-w-[22rem] p-3 text-left font-normal"><span className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3"><Thumb post={post} /><Title post={post} /></span></th>
                  {!youtube && view === "overview" && <td className="p-3">{NAMES[post.platform] ?? post.platform}</td>}
                  <td className="whitespace-nowrap p-3">{formatDay(post.publishedDay)}</td>
                  <td className="numeral p-3 text-right font-normal">{post.durationSeconds === null ? NA : clock(post.durationSeconds)}</td>
                  {youtube && <><td className="numeral p-3 text-right">{formatFigure(post.period?.views)}</td><td className="numeral p-3 text-right font-normal">{formatFigure(post.period?.watchMinutes, "minutes")}</td></>}
                  <td className="numeral p-3 text-right font-normal">{formatFigure(post.lifetime.views)}</td><td className="numeral p-3 text-right font-normal">{formatFigure(post.lifetime.likes)}</td>
                  <td className="numeral p-3 text-right font-normal">{formatFigure(post.lifetime.comments)}</td><td className="numeral p-3 text-right font-normal">{formatFigure(post.lifetime.shares)}</td>
                  {!youtube && <td className="numeral p-3 text-right font-normal">{formatFigure(post.lifetime.reach)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="empty-state">{total ? "No post matches these filters." : "No post has been read from the connected accounts yet. Press Refresh figures after connecting an account."}</p>}
      {rows.length > 0 && <Pager page={paged.page} pages={paged.pages} total={rows.length} noun="post" onPage={(page) => set({ page: page === 0 ? "" : String(page + 1) })} />}
    </section>
  );
}
