import { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toNumber } from "@/lib/checked";

export interface TrendPoint {
  date: string | null;
  value?: number;
}

export interface DistributionPoint {
  label: string;
  value: number;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const CHART_COLORS = ["var(--primary)", "var(--accent)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

function monthBuckets(count = 6) {
  const now = new Date();
  return Array.from({ length: count }, (_, index) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (count - index - 1), 1);
    return {
      key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      label: MONTHS[d.getMonth()] ?? "",
    };
  });
}

function bucket(points: TrendPoint[], mode: "count" | "sum") {
  const buckets = monthBuckets();
  const map = new Map(buckets.map((item) => [item.key, 0]));
  points.forEach((point) => {
    if (!point.date) return;
    const key = point.date.slice(0, 7);
    if (map.has(key)) map.set(key, (map.get(key) ?? 0) + (mode === "sum" ? toNumber(point.value ?? 0) : 1));
  });
  return buckets.map((item) => ({ month: item.label, value: map.get(item.key) ?? 0 }));
}

const compact = (value: number) =>
  value >= 100000 ? `₹${(value / 100000).toFixed(1)}L` : value >= 1000 ? `₹${Math.round(value / 1000)}k` : String(value);

function Frame({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="panel min-w-0 overflow-hidden p-5 shadow-raised sm:p-6">
      <div className="mb-1 h-0.5 w-10 rounded-full bg-primary" />
      <div className="mt-3 flex items-baseline justify-between gap-3">
        <h2 className="text-section">{title}</h2>
        <span className="rounded-md border border-border bg-secondary/60 px-2.5 py-1 text-xs font-medium text-muted-foreground">{hint}</span>
      </div>
      <div className="mt-5 h-60 w-full">{children}</div>
    </section>
  );
}

export function DashboardCharts({
  trend,
  trendTitle,
  trendHint,
  trendMode = "count",
  distribution,
  distributionTitle,
}: {
  trend: TrendPoint[];
  trendTitle: string;
  trendHint: string;
  trendMode?: "count" | "sum";
  distribution: DistributionPoint[];
  distributionTitle: string;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const series = useMemo(() => bucket(trend, trendMode), [trend, trendMode]);
  const total = distribution.reduce((sum, item) => sum + item.value, 0);

  if (!mounted) return <div className="mt-6 grid h-72 animate-pulse gap-4 lg:grid-cols-[1.6fr_1fr]"><div className="bg-muted rounded-lg" /><div className="bg-muted rounded-lg" /></div>;

  return (
    <div className="mt-6 grid gap-5 lg:grid-cols-[1.65fr_1fr]">
      <Frame title={trendTitle} hint={trendHint}>
        <ResponsiveContainer width="100%" height="100%">
          {trendMode === "sum" ? (
            <AreaChart data={series} margin={{ top: 8, right: 8, left: -4, bottom: 0 }}>
              <defs><linearGradient id="dashboardTrend" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--primary)" stopOpacity={0.32} /><stop offset="100%" stopColor="var(--primary)" stopOpacity={0.02} /></linearGradient></defs>
              <CartesianGrid strokeDasharray="2 6" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={11} />
              <YAxis tickLine={false} axisLine={false} width={54} fontSize={11} tickFormatter={(value) => compact(Number(value))} />
              <Tooltip formatter={(value) => compact(Number(value))} contentStyle={{ borderRadius: 8, border: "1px solid var(--border)", background: "var(--card)", fontSize: 12 }} />
              <Area type="monotone" dataKey="value" stroke="var(--primary)" strokeWidth={2.5} fill="url(#dashboardTrend)" />
            </AreaChart>
          ) : (
            <BarChart data={series} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={11} />
              <YAxis tickLine={false} axisLine={false} fontSize={11} allowDecimals={false} />
              <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid var(--border)", background: "var(--card)", fontSize: 12 }} />
              <Bar dataKey="value" fill="var(--primary)" radius={[4, 4, 0, 0]} maxBarSize={46} />
            </BarChart>
          )}
        </ResponsiveContainer>
      </Frame>

      <Frame title={distributionTitle} hint={`${total} total`}>
        {total === 0 ? <div className="text-muted-foreground flex h-full items-center justify-center text-sm">No data yet</div> : (
          <div className="grid h-full grid-cols-[minmax(130px,1fr)_1fr] items-center gap-2">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart><Pie data={distribution} dataKey="value" nameKey="label" innerRadius="58%" outerRadius="82%" paddingAngle={3} stroke="var(--card)">{distribution.map((item, index) => <Cell key={item.label} fill={CHART_COLORS[index % CHART_COLORS.length]} />)}</Pie><Tooltip contentStyle={{ borderRadius: 8, border: "1px solid var(--border)", background: "var(--card)", fontSize: 12 }} /></PieChart>
            </ResponsiveContainer>
            <div className="space-y-2.5">
              {distribution.map((item, index) => <div key={item.label} className="flex items-center justify-between gap-3 text-xs"><span className="flex min-w-0 items-center gap-2"><i className="size-2 shrink-0 rounded-full" style={{ background: CHART_COLORS[index % CHART_COLORS.length] }} /><span className="truncate">{item.label}</span></span><b className="numeral">{item.value}</b></div>)}
            </div>
          </div>
        )}
      </Frame>
    </div>
  );
}
