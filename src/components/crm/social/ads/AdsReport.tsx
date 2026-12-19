import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AdReport } from "@/lib/crm/social-ads";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { adsApi } from "@/lib/crm/social-ads";
import { field } from "../shared";
import { adProviderName, adStatus, clickRate, costPerLead, figure, money, optionalFigure, returnOnSpend } from "./ads-text";

/** Marketing report: what the launched ad campaigns spent and brought in over the chosen days (India time). */
export function AdsReport() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const valid = !from || !to || from <= to;
  const report = useQuery({ queryKey: ["ads-report", from, to], queryFn: () => adsApi.report({ ...(from ? { from } : {}), ...(to ? { to } : {}) }), enabled: valid });
  const data = report.data;
  return (
    <section className="grid gap-4" aria-label="Ad campaign figures">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
        <div><h3 className="font-semibold">Ad campaigns</h3><p className="text-sm text-muted-foreground">{data ? `${data.from} to ${data.to}` : "Last 30 days"} · figures as Meta and Google report them</p></div>
        <label className={field}>From<Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className={field}>To<Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {!valid && <p role="alert" className="text-sm text-destructive">The From date must be on or before the To date.</p>}
      {report.isError && <p role="alert" className="text-sm text-destructive">{report.error.message}</p>}
      {report.isPending && valid && <p className="text-sm text-muted-foreground">Loading ad figures…</p>}
      {data && !data.ready && <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Ad campaigns are not set up on the server yet.</p>}
      {data?.ready && data.campaigns.length === 0 && <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">No ad campaign has been launched yet.</p>}
      {data?.ready && data.totals.length > 0 && (
        <div className="grid gap-3 lg:grid-cols-2">
          {data.totals.map((t) => (
            <article key={`${t.provider}-${t.currency}`} className="grid gap-3 rounded-xl border bg-card p-4">
              <h4 className="font-semibold">{adProviderName(t.provider)} <span className="font-normal text-muted-foreground">· {t.campaigns} campaign{t.campaigns === 1 ? "" : "s"}</span></h4>
              <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
                {[["Daily budget (running)", money(t.dailyBudget ?? 0, t.currency)], ["Spent", money(t.spend, t.currency)], ["Impressions", figure(t.impressions)], ["Clicks", figure(t.clicks)], ["CTR", clickRate(t.clicks, t.impressions)], ["Leads", figure(t.leads)], ["Cost per lead", costPerLead(t.spend, t.leads, t.currency)], ["Conversions", optionalFigure(t.conversions)], ["Revenue", money(t.revenue ?? 0, "INR")], ["ROAS", returnOnSpend(t.revenue, t.spend, t.currency)]].map(([title, value]) => <div key={title} className="stat-tile px-3 py-2"><dt className="text-xs text-muted-foreground">{title}</dt><dd className="font-semibold">{value}</dd></div>)}
              </dl>
            </article>
          ))}
        </div>
      )}
      {data?.ready && data.trends?.length ? <AdTrends rows={data.trends} /> : null}
      {data?.ready && data.campaigns.length > 0 && (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[72rem] text-sm">
            <thead className="bg-muted text-left text-xs text-muted-foreground"><tr>{["Campaign", "Platform", "Prepared by", "Now", "Daily budget", "Spent", "Impressions", "Clicks", "CTR", "Leads", "Cost per lead", "Conversions", "Revenue", "ROAS"].map((title) => <th key={title} className="p-3 font-medium whitespace-nowrap">{title}</th>)}</tr></thead>
            <tbody>
              {data.campaigns.map((c) => (
                <tr key={c.taskId} className="border-t">
                  <td className="p-3 font-medium">{c.name}{c.outside ? <span className="block text-xs font-normal text-muted-foreground">Created outside the CRM{c.account ? ` · ${c.account}` : ""}</span> : null}</td><td className="p-3 whitespace-nowrap">{adProviderName(c.provider)}</td><td className="p-3 whitespace-nowrap">{c.assignee ?? "—"}</td><td className="p-3 whitespace-nowrap">{adStatus(c.status).label}</td>
                  <td className="p-3 whitespace-nowrap">{money(c.dailyBudget ?? 0, c.currency)}</td><td className="p-3 whitespace-nowrap">{money(c.spend, c.currency)}</td><td className="p-3">{figure(c.impressions)}</td><td className="p-3">{figure(c.clicks)}</td><td className="p-3">{clickRate(c.clicks, c.impressions)}</td><td className="p-3">{figure(c.leads)}</td><td className="p-3 whitespace-nowrap">{costPerLead(c.spend, c.leads, c.currency)}</td><td className="p-3 whitespace-nowrap">{optionalFigure(c.conversions)}</td><td className="p-3 whitespace-nowrap">{money(c.revenue ?? 0, "INR")}</td><td className="p-3">{returnOnSpend(c.revenue, c.spend, c.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Leads are the enquiries that reached Lead Desk marked with the campaign. Conversions are what the platform itself reported. Revenue is the payments Finance confirmed in these days for those leads, in INR. ROAS is available for INR accounts only. Charts show reported days only. Platform figures cover the last 30 days at most.</p>
    </section>
  );
}

function AdTrends({ rows }: { rows: NonNullable<AdReport["trends"]> }) {
  const currencies = [...new Set(rows.map((row) => row.currency).filter((code): code is string => code !== null))];
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {[...currencies, null].map((currency) => {
        const points = rows.filter((row) => row.currency === currency);
        if (!points.length) return null;
        const title = currency === null ? "Leads received" : "Spend · " + (currency || "Currency unknown");
        return (
          <article className="min-w-0 rounded-xl border bg-card p-4" key={title}>
            <h4 className="mb-3 font-semibold">{title}</h4>
            <ResponsiveContainer width="100%" height={190}>
              <BarChart data={points}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="day" fontSize={11} minTickGap={20} tickFormatter={(day: string) => day.slice(5)} />
                <YAxis allowDecimals={currency !== null} fontSize={11} width={56} />
                <Tooltip />
                <Bar name={title} dataKey={currency === null ? "leads" : "spend"} fill={currency === null ? "#07846d" : "#5267bc"} maxBarSize={32} radius={[4,4,0,0]} />
              </BarChart>
            </ResponsiveContainer>
          </article>
        );
      })}
    </div>
  );
}
