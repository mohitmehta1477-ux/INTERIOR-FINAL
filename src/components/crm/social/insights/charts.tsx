import { useEffect, useState, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { NA, formatFigure, type FigureFormat } from "@/lib/crm/social-insights";
import type { ComparisonRow, MetricDef, OverviewPoint, SplitPoint, SplitRow, TrendPoint } from "@/lib/crm/social-insights-view";

export const PLATFORM_COLORS: Record<string, string> = { youtube: "var(--chart-5)", facebook: "var(--chart-1)", instagram: "var(--chart-4)" };
const NAMES: Record<string, string> = { youtube: "YouTube", facebook: "Facebook", instagram: "Instagram" };
const SPLIT_COLORS: Record<string, string> = { shorts: "var(--chart-5)", long: "var(--chart-1)", live: "var(--chart-3)" };
const TIP = { borderRadius: 8, border: "1px solid var(--border)", background: "var(--card)", fontSize: 12 };
const compact = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });
const axis = (value: unknown) => (typeof value === "number" ? compact.format(value) : "");
const tip = (format: FigureFormat) => (value: unknown) => (typeof value === "number" ? formatFigure(value, format) : NA);
const select = "h-9 rounded-md border border-input bg-background px-3 text-sm";

/** Recharts measures the page, so a chart is drawn only in the browser. */
function useMounted() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}

export function ChartFrame({ title, hint, action, empty, children }: { title: string; hint?: string; action?: ReactNode; empty?: boolean; children: ReactNode }) {
  const mounted = useMounted();
  return (
    <section className="panel grid min-w-0 gap-3 p-5" aria-label={title}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0"><h4 className="truncate font-semibold">{title}</h4>{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
        {action}
      </div>
      <div className="h-64 w-full">
        {empty ? <div className="flex h-full items-center justify-center rounded-lg bg-muted/40 px-4 text-center text-sm text-muted-foreground">The platform reported nothing for these days.</div>
          : mounted ? children : <div className="h-full animate-pulse rounded-lg bg-muted" />}
      </div>
    </section>
  );
}

export function MetricSelect({ metrics, value, onChange, label }: { metrics: MetricDef[]; value: string; onChange: (key: string) => void; label: string }) {
  return <select aria-label={label} className={select} value={value} onChange={(e) => onChange(e.target.value)}>{metrics.map((m) => <option key={m.key} value={m.key}>{m.title}</option>)}</select>;
}

/** One figure by day, with the same day of the period before as a dashed line. Days a platform did not report are gaps, not zeros. */
export function TrendChart({ points, metric, color, action }: { points: TrendPoint[]; metric: MetricDef; color: string; action?: ReactNode }) {
  const empty = !points.some((p) => p.current !== null || p.previous !== null);
  return (
    <ChartFrame title={`${metric.title} by day`} hint="Solid: these days · dashed: the days before" action={action} empty={empty}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="2 6" stroke="var(--border)" vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} minTickGap={24} />
          <YAxis tickLine={false} axisLine={false} width={48} fontSize={11} tickFormatter={axis} />
          <Tooltip formatter={tip(metric.format)} contentStyle={TIP} />
          <Line isAnimationActive={false} type="monotone" name="Days before" dataKey="previous" stroke="var(--muted-foreground)" strokeDasharray="4 4" strokeWidth={1.5} dot={false} connectNulls={false} />
          <Line isAnimationActive={false} type="monotone" name="These days" dataKey="current" stroke={color} strokeWidth={2.5} dot={points.length <= 31 ? { r: 2.5 } : false} connectNulls={false} />
        </LineChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

export function OverviewChart({ points, metric, action }: { points: OverviewPoint[]; metric: MetricDef; action?: ReactNode }) {
  const empty = !points.some((p) => p.youtube !== null || p.facebook !== null || p.instagram !== null);
  return (
    <ChartFrame title={`${metric.title} by day`} hint="One line per platform" action={action} empty={empty}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="2 6" stroke="var(--border)" vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} minTickGap={24} />
          <YAxis tickLine={false} axisLine={false} width={48} fontSize={11} tickFormatter={axis} />
          <Tooltip formatter={tip(metric.format)} contentStyle={TIP} />
          <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
          {Object.entries(NAMES).map(([key, name]) => <Line isAnimationActive={false} key={key} type="monotone" name={name} dataKey={key} stroke={PLATFORM_COLORS[key] ?? "var(--primary)"} strokeWidth={2.25} dot={false} connectNulls={false} />)}
        </LineChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

export function ComparisonChart({ rows, metric }: { rows: ComparisonRow[]; metric: MetricDef }) {
  const data = rows.map((row) => ({ name: NAMES[row.platform] ?? row.platform, current: row.current, previous: row.previous }));
  return (
    <ChartFrame title={`${metric.title} by platform`} hint="These days beside the days before" empty={!rows.some((row) => row.current !== null || row.previous !== null)}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="2 6" stroke="var(--border)" vertical={false} />
          <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={11} />
          <YAxis tickLine={false} axisLine={false} width={48} fontSize={11} tickFormatter={axis} />
          <Tooltip formatter={tip(metric.format)} contentStyle={TIP} cursor={{ fill: "var(--muted)", opacity: 0.4 }} />
          <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
          <Bar isAnimationActive={false} name="Days before" dataKey="previous" fill="var(--muted-foreground)" opacity={0.45} radius={[4, 4, 0, 0]} maxBarSize={36} />
          <Bar isAnimationActive={false} name="These days" dataKey="current" fill="var(--primary)" radius={[4, 4, 0, 0]} maxBarSize={36} />
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

export interface BarSeries { key: string; name: string; color: string }
/** Several figures per day as bars standing on each other. */
export function StackedDays({ title, hint, points, series, format = "number" }: { title: string; hint?: string; points: Record<string, string | number | null>[]; series: BarSeries[]; format?: FigureFormat }) {
  const empty = !points.some((point) => series.some((s) => typeof point[s.key] === "number"));
  return (
    <ChartFrame title={title} {...(hint ? { hint } : {})} empty={empty}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="2 6" stroke="var(--border)" vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} minTickGap={24} />
          <YAxis tickLine={false} axisLine={false} width={48} fontSize={11} tickFormatter={axis} />
          <Tooltip formatter={tip(format)} contentStyle={TIP} cursor={{ fill: "var(--muted)", opacity: 0.4 }} />
          <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
          {series.map((s) => <Bar isAnimationActive={false} key={s.key} name={s.name} dataKey={s.key} stackId="day" fill={s.color} maxBarSize={28} />)}
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

export const SPLIT_SERIES: BarSeries[] = [{ key: "shorts", name: "Shorts", color: SPLIT_COLORS["shorts"] ?? "" }, { key: "long", name: "Long-form", color: SPLIT_COLORS["long"] ?? "" }, { key: "live", name: "Live", color: SPLIT_COLORS["live"] ?? "" }];
export const splitPoints = (points: SplitPoint[]): Record<string, string | number | null>[] => points.map((p) => ({ label: p.label, shorts: p.shorts, long: p.long, live: p.live }));

/** Each kind's share of the period's views. */
export function SplitDonut({ rows }: { rows: SplitRow[] }) {
  const slices = rows.flatMap((row) => (row.views !== null && row.views > 0 ? [{ key: row.key, name: row.title, value: row.views }] : []));
  return (
    <ChartFrame title="Share of views" hint="As YouTube Analytics reports them for these days" empty={!slices.length}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie isAnimationActive={false} data={slices} dataKey="value" nameKey="name" innerRadius="55%" outerRadius="82%" paddingAngle={3} stroke="var(--card)">
            {slices.map((slice) => <Cell key={slice.key} fill={SPLIT_COLORS[slice.key] ?? "var(--primary)"} />)}
          </Pie>
          <Tooltip formatter={tip("number")} contentStyle={TIP} />
          <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
        </PieChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}
