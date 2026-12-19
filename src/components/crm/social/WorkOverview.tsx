import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, BadgeCheck, ClipboardList, Hourglass } from "lucide-react";
import { socialWorkApi } from "@/lib/crm/social";

const percent = (done: number, all: number) => (all > 0 ? Math.min(100, Math.round((done / all) * 100)) : 0);

/** A labelled bar: how much of a monthly target is met. With nothing planned it says so instead of showing 0%. */
export function TargetBar({ title, done, all, unit, tone }: { title: string; done: number; all: number; unit: string; tone: "primary" | "accent" }) {
  const share = percent(done, all);
  return (
    <div className="panel grid gap-2 p-4">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3">
        <p className="truncate text-sm font-medium">{title}</p>
        <p className="numeral text-lg">{all > 0 ? `${share}%` : "—"}</p>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={share}>
        <div className={`h-full rounded-full ${tone === "primary" ? "bg-primary" : "bg-accent"}`} style={{ width: `${share}%` }} />
      </div>
      <p className="text-xs text-muted-foreground">{all > 0 ? `${done} of ${all} ${unit}` : `No ${unit} planned this month`}</p>
    </div>
  );
}

/** The month at a glance for whoever is signed in (their own work, their reporting team, or the department):
 * assigned, approved, pending and overdue work, and how far the work and publishing targets are met.
 * Every number comes from the server's one counting rule, so it matches the reports. */
export function WorkOverview() {
  const month = useQuery({ queryKey: ["social-monthly", "overview"], queryFn: () => socialWorkApi.monthly({}), refetchInterval: 60000 });
  if (month.isError) return <p role="alert" className="text-sm text-destructive">{month.error.message}</p>;
  if (!month.data) return <p className="loading-state text-sm text-muted-foreground">Loading this month…</p>;
  const { totals, targets } = month.data;
  const cards = [
    { title: "Assigned", value: totals.total, icon: ClipboardList, note: "tasks due this month" },
    { title: "Approved", value: totals.completed, icon: BadgeCheck, note: `${totals.percent}% of assigned` },
    { title: "Pending", value: totals.total - totals.completed, icon: Hourglass, note: `${totals.underReview} waiting for review` },
    { title: "Overdue", value: totals.overdue, icon: AlertTriangle, note: "not approved, past deadline" },
  ];
  return (
    <section className="grid gap-3" aria-label="This month">
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((card) => (
          <li key={card.title} className="stat-tile min-w-0 p-4">
            <card.icon className="size-5" aria-hidden />
            <p className="numeral mt-3 text-3xl">{card.value}</p>
            <p className="truncate text-sm font-medium">{card.title}</p>
            <p className="truncate text-xs text-muted-foreground">{card.note}</p>
          </li>
        ))}
      </ul>
      <div className="grid gap-3 md:grid-cols-2">
        <TargetBar title="Work target" done={targets.work.completed} all={targets.work.assigned} unit="approved units" tone="primary" />
        <TargetBar title="Publishing target" done={targets.publishing.published} all={targets.publishing.assigned} unit="confirmed posts" tone="accent" />
      </div>
    </section>
  );
}
