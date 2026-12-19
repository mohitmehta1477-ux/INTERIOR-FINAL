import { useState } from "react";
import { ArrowDown, ArrowDownRight, ArrowUp, ArrowUpDown, ArrowUpRight, ChevronLeft, ChevronRight, FileSpreadsheet, FileText, Minus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/checked";
import { RANGE_PRESETS, formatDay, formatFigure, type DayRange } from "@/lib/crm/social-insights";
import type { Kpi } from "@/lib/crm/social-insights-view";
import type { useInsightFilters } from "./filters";

type Filters = ReturnType<typeof useInsightFilters>;

/** Up or down against the days before. A figure with nothing to compare with says so instead of showing 0%. */
export function Growth({ value }: { value: number | null }) {
  if (value === null) return <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Minus className="size-3.5" aria-hidden />No comparison</span>;
  const Icon = value > 0 ? ArrowUpRight : value < 0 ? ArrowDownRight : Minus;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-semibold ${value > 0 ? "text-(--ink-mint)" : value < 0 ? "text-destructive" : "text-muted-foreground"}`}>
      <Icon className="size-3.5" aria-hidden />{formatFigure(value, value > 0 ? "signed" : "number")}%<span className="font-normal text-muted-foreground">vs days before</span>
    </span>
  );
}

export function KpiGrid({ cards, label }: { cards: Kpi[]; label: string }) {
  return (
    <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label={label}>
      {cards.map((card) => (
        <li key={card.key} className="stat-tile min-w-0 p-4">
          <p className="truncate text-sm text-muted-foreground">{card.title}</p>
          <p className="numeral mt-2 truncate text-2xl">{formatFigure(card.value, card.format)}</p>
          <div className="mt-2 min-h-4">{card.note ? <span className="text-xs text-muted-foreground">{card.note}</span> : <Growth value={card.growth} />}</div>
          {!card.note && <p className="mt-1 truncate text-xs text-muted-foreground">Days before: {formatFigure(card.previous, card.format)}</p>}
        </li>
      ))}
    </ul>
  );
}

/** The days every figure on the screen covers, and the equally long period they are compared with. */
export function DateFilterBar({ filters, previous }: { filters: Filters; previous: DayRange | null }) {
  const { preset, range, search, today, problem, set } = filters;
  return (
    <section className="panel grid gap-3 p-4" aria-label="Date filter">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Days shown">
        {RANGE_PRESETS.map(([key, title]) => (
          <button type="button" key={key} aria-pressed={preset === key} className={preset === key ? "pill pill-active" : "pill"}
            onClick={() => set(key === "custom" ? { range: key, from: search.from ?? range.from, to: search.to ?? range.to, page: "" } : { range: key === "30d" ? "" : key, from: "", to: "", page: "" })}>{title}</button>
        ))}
      </div>
      {preset === "custom" && (
        <div className="grid gap-3 sm:grid-cols-[repeat(2,minmax(0,14rem))]">
          <label className="grid gap-1 text-sm font-medium">From<Input type="date" value={search.from ?? ""} max={search.to ?? today} onChange={(e) => set({ from: e.target.value, page: "" })} /></label>
          <label className="grid gap-1 text-sm font-medium">To<Input type="date" value={search.to ?? ""} min={search.from ?? ""} max={today} onChange={(e) => set({ to: e.target.value, page: "" })} /></label>
        </div>
      )}
      {problem && <p role="alert" className="text-sm text-destructive">{problem} Showing the last 30 days until then.</p>}
      <p className="text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{formatDay(range.from)} – {formatDay(range.to)}</span>
        {previous && <> · compared with {formatDay(previous.from)} – {formatDay(previous.to)}</>} · India time
      </p>
    </section>
  );
}

/** Excel and PDF of what is on screen. The files are made in the browser, so nothing is sent anywhere. */
export function ExportButtons({ disabled, onExcel, onPdf }: { disabled: boolean; onExcel: () => Promise<void>; onPdf: () => Promise<void> }) {
  const [busy, setBusy] = useState<"excel" | "pdf" | null>(null);
  const run = async (kind: "excel" | "pdf", make: () => Promise<void>) => {
    setBusy(kind);
    try { await make(); toast.success(kind === "excel" ? "Excel file ready" : "PDF ready"); }
    catch (error) { toast.error(errorMessage(error, "The file could not be made. Try again.")); }
    finally { setBusy(null); }
  };
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" size="sm" disabled={disabled || busy !== null} onClick={() => run("excel", onExcel)}><FileSpreadsheet className="size-4" aria-hidden />{busy === "excel" ? "Preparing…" : "Export Excel"}</Button>
      <Button type="button" variant="outline" size="sm" disabled={disabled || busy !== null} onClick={() => run("pdf", onPdf)}><FileText className="size-4" aria-hidden />{busy === "pdf" ? "Preparing…" : "Export PDF"}</Button>
    </div>
  );
}

/** A column heading that sorts the table; pressing the sorted column turns the order round. */
export function SortHeader({ name, title, sort, descending, onSort, right = true }: { name: string; title: string; sort: string; descending: boolean; onSort: (name: string, descending: boolean) => void; right?: boolean }) {
  const active = sort === name, Icon = active ? (descending ? ArrowDown : ArrowUp) : ArrowUpDown;
  return (
    <th scope="col" className={`p-3 font-medium ${right ? "text-right" : "text-left"}`} aria-sort={active ? (descending ? "descending" : "ascending") : "none"}>
      <button type="button" className={`inline-flex items-center gap-1 rounded-sm outline-hidden ring-ring hover:text-foreground focus-visible:ring-2 ${active ? "text-foreground" : ""}`} onClick={() => onSort(name, active ? !descending : true)}>
        {title}<Icon className={`size-3.5 ${active ? "" : "opacity-50"}`} aria-hidden />
      </button>
    </th>
  );
}

export function Pager({ page, pages, total, noun, onPage }: { page: number; pages: number; total: number; noun: string; onPage: (page: number) => void }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-sm">
      <p className="truncate text-muted-foreground">{total.toLocaleString("en-IN")} {noun}{total === 1 ? "" : "s"} · page {page + 1} of {pages}</p>
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" disabled={page <= 0} onClick={() => onPage(page - 1)}><ChevronLeft className="size-4" aria-hidden />Previous</Button>
        <Button type="button" variant="outline" size="sm" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>Next<ChevronRight className="size-4" aria-hidden /></Button>
      </div>
    </div>
  );
}
