import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { db } from "@/lib/crm/db";
import { listProjectUpdates } from "@/lib/payments.functions";
import { toNumber } from "@/lib/checked";

const inr = (n: number) =>
  "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n || 0);

/** Everything that happened on the project, in one place. */
export function ProjectTimeline({
  projectId,
  customerView = false,
  hideMoney = false,
}: {
  projectId: string;
  customerView?: boolean;
  /** Delivery teams: no payment events and no amounts. */
  hideMoney?: boolean;
}) {
  const list = useServerFn(listProjectUpdates);
  const query = useQuery({
    queryKey: ["project-updates", projectId, customerView],
    queryFn: () => list({ data: { projectId, customerView } }),
  });
  const teamQuery = useQuery({
    queryKey: ["team"],
    queryFn: () => db.listEmployees(),
    enabled: !customerView,
  });

  const nameOf = (id: string | null) =>
    (teamQuery.data ?? []).find((t) => t.id === id)?.full_name || "System";

  const rows = (query.data ?? []).filter(
    (u) => !hideMoney || !/payment|paid|refund|advance|collection/i.test(u.event_type),
  );
  if (query.isLoading) {
    return <p className="loading-state text-muted-foreground mt-4 text-sm">Loading updates…</p>;
  }
  if (rows.length === 0) {
    return (
      <p className="text-muted-foreground mt-4 text-sm">
        No updates yet. You will get an email for every update.
      </p>
    );
  }

  return (
    <div className="border-border mt-4 border-t pt-4">
      <p className="eyebrow">Activity timeline</p>
      <ul className="mt-3 space-y-3">
        {rows.map((u) => (
          <li key={u.id} className="text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-medium">{u.title}</span>
              <span className="text-muted-foreground text-xs">
                {new Date(u.created_at).toLocaleString("en-IN", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
                {!customerView ? ` · ${nameOf(u.actor_id)}` : ""}
                {u.email_sent ? " · emailed" : ""}
              </span>
            </div>
            {u.body && <p className="text-muted-foreground mt-0.5">{u.body}</p>}
            {!hideMoney && u.amount != null && (
              <p className="numeral mt-0.5 text-sm">{inr(toNumber(u.amount))}</p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
