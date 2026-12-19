import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { AppShell, useCurrentUser } from "@/components/crm/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { db } from "@/lib/crm/db";
import { isClosed, isConverted } from "@/lib/crm/types";
import { inr } from "@/lib/crm/money";

export const Route = createFileRoute("/_authenticated/performance")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Performance — Interior Home Expert CRM" },
      {
        name: "description",
        content: "Monthly targets, conversions and activity scores for every executive.",
      },
      { property: "og:title", content: "Performance — Interior Home Expert CRM" },
      {
        property: "og:description",
        content: "Monthly targets, conversions and activity scores for every executive.",
      },
    ],
  }),
  component: PerformancePage,
});

function monthKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

function PerformancePage() {
  const qc = useQueryClient();
  const me = useCurrentUser();
  const [month, setMonth] = useState(() => monthKey(new Date()).slice(0, 7));
  const period = `${month}-01`;

  const leadsQuery = useQuery({ queryKey: ["leads"], queryFn: () => db.listLeads() });
  const teamQuery = useQuery({ queryKey: ["team"], queryFn: () => db.listEmployees() });
  const activityQuery = useQuery({
    queryKey: ["activities"],
    queryFn: () => db.listActivities(),
  });
  const targetsQuery = useQuery({
    queryKey: ["targets", period],
    queryFn: () => db.listTargets(period),
  });

  const [draft, setDraft] = useState<Record<string, { revenue: string; leads: string }>>(
    {},
  );

  const saveTarget = useMutation({
    mutationFn: (input: {
      user_id: string;
      revenue_target: number;
      lead_target: number;
    }) => db.setTarget({ ...input, period_month: period }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["targets", period] });
      toast.success("Target saved");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Scope: super admin sees everyone, others only themselves + their reporting line.
  const visibleTeam = useMemo(() => {
    const all = teamQuery.data ?? [];
    const myId = me.data?.id ?? "";
    if (!myId) return [];
    if (me.data?.isSuperAdmin) return all;
    const mine = new Set<string>([myId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const e of all) {
        if (e.manager_id && mine.has(e.manager_id) && !mine.has(e.id)) {
          mine.add(e.id);
          grew = true;
        }
      }
    }
    return all.filter((e) => mine.has(e.id));
  }, [teamQuery.data, me.data?.id, me.data?.isSuperAdmin]);

  const rows = useMemo(() => {
    const leads = leadsQuery.data ?? [];
    const acts = activityQuery.data ?? [];
    const targets = targetsQuery.data ?? [];
    return visibleTeam.map((emp) => {
      const inMonth = leads.filter(
        (l) => l.assigned_to === emp.id && l.created_at.slice(0, 7) === month,
      );
      const won = inMonth.filter((l) => isConverted(l.status));
      const lost = inMonth.filter((l) => l.status === "lost");
      const revenue = won.reduce((s, l) => s + (l.budget ?? 0), 0);
      const pipeline = inMonth
        .filter((l) => !isClosed(l.status))
        .reduce((s, l) => s + (l.budget ?? 0), 0);
      const activityCount = acts.filter(
        (a) => a.user_id === emp.id && a.completed_at.slice(0, 7) === month,
      ).length;
      const target = targets.find((t) => t.user_id === emp.id);
      const closed = won.length + lost.length;
      return {
        emp,
        leads: inMonth.length,
        won: won.length,
        revenue,
        pipeline,
        activityCount,
        conversion: closed ? Math.round((won.length / closed) * 100) : 0,
        revenueTarget: target?.revenue_target ?? 0,
        leadTarget: target?.lead_target ?? 0,
      };
    });
  }, [leadsQuery.data, visibleTeam, activityQuery.data, targetsQuery.data, month]);


  const canSetTargets = me.data?.canManageTeam ?? false;

  const totals = rows.reduce(
    (acc, r) => ({
      leads: acc.leads + r.leads,
      won: acc.won + r.won,
      revenue: acc.revenue + r.revenue,
      target: acc.target + r.revenueTarget,
      activities: acc.activities + r.activityCount,
    }),
    { leads: 0, won: 0, revenue: 0, target: 0, activities: 0 },
  );

  return (
    <AppShell>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Scorecard</p>
          <h1 className="mt-1.5 text-display">
            Performance
          </h1>
          <p className="text-muted-foreground mt-3 text-sm">
            Month-wise scorecard for every executive in your reporting line.
          </p>
        </div>
        <Input
          type="month"
          className="w-auto"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
        />
      </div>

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Revenue converted", value: inr(totals.revenue) },
          { label: "Team target", value: inr(totals.target) },
          {
            label: "Target achieved",
            value: totals.target
              ? `${Math.round((totals.revenue / totals.target) * 100)}%`
              : "—",
          },
          { label: "Activities", value: String(totals.activities) },
        ].map((c) => (
          <div key={c.label} className="stat-tile p-5">
            <p className="eyebrow">{c.label}</p>
            <p className="numeral mt-3 text-[1.65rem] leading-none">{c.value}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 space-y-3">
        {rows.map((r) => {
          const pct = r.revenueTarget
            ? Math.min(100, Math.round((r.revenue / r.revenueTarget) * 100))
            : 0;
          const d = draft[r.emp.id] ?? {
            revenue: String(r.revenueTarget || ""),
            leads: String(r.leadTarget || ""),
          };
          return (
            <article key={r.emp.id} className="panel-interactive p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-section">
                    {r.emp.full_name || "Unnamed"}
                  </h2>
                  <p className="text-muted-foreground mt-1 text-sm">
                    {r.emp.designation || "Sales"}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm sm:grid-cols-5">
                  {[
                    ["Leads", `${r.leads}${r.leadTarget ? ` / ${r.leadTarget}` : ""}`],
                    ["Converted", String(r.won)],
                    ["Conversion", `${r.conversion}%`],
                    ["Revenue", inr(r.revenue)],
                    ["Activities", String(r.activityCount)],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <p className="text-muted-foreground text-xs tracking-wide uppercase">
                        {label}
                      </p>
                      <p className="mt-0.5 font-medium">{value}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-4">
                <div className="text-muted-foreground flex justify-between text-xs">
                  <span>
                    Target {r.revenueTarget ? inr(r.revenueTarget) : "not set"}
                  </span>
                  <span>{r.revenueTarget ? `${pct}%` : ""}</span>
                </div>
                <div className="bg-secondary mt-1.5 h-2 overflow-hidden rounded-full">
                  <div className="bg-primary h-full" style={{ width: `${pct}%` }} />
                </div>
              </div>

              {canSetTargets && r.emp.id !== me.data?.id && (
                <div className="mt-4 flex flex-wrap items-end gap-2">
                  <div>
                    <label htmlFor={`revenue-target-${r.emp.id}`} className="text-muted-foreground text-xs">
                      Revenue target
                    </label>
                    <Input
                      id={`revenue-target-${r.emp.id}`}
                      type="number"
                      min="0"
                      className="w-40"
                      value={d.revenue}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          [r.emp.id]: { ...d, revenue: e.target.value },
                        })
                      }
                    />
                  </div>
                  <div>
                    <label htmlFor={`lead-target-${r.emp.id}`} className="text-muted-foreground text-xs">Lead target</label>
                    <Input
                      id={`lead-target-${r.emp.id}`}
                      type="number"
                      min="0"
                      className="w-28"
                      value={d.leads}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          [r.emp.id]: { ...d, leads: e.target.value },
                        })
                      }
                    />
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={saveTarget.isPending}
                    onClick={() =>
                      saveTarget.mutate({
                        user_id: r.emp.id,
                        revenue_target: Number(d.revenue || 0),
                        lead_target: Number(d.leads || 0),
                      })
                    }
                  >
                    Save target
                  </Button>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </AppShell>
  );
}
