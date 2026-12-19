import { useQuery } from "@tanstack/react-query";
import { hrApi, LEAVE_NAMES } from "@/lib/crm/hr-payroll";

/** Leave left for the running leave year: the signed-in person's own, or one employee's for whoever may view them. */
export function LeaveBalances({ userId }: { userId?: string }) {
  const balances = useQuery({ queryKey: ["leaves", "balances", userId ?? "me"], queryFn: () => hrApi.balances(userId) });
  if (balances.isError) return <p role="alert" className="text-sm text-destructive">{balances.error.message}</p>;
  if (!balances.data) return <p className="loading-state text-sm text-muted-foreground">Loading leave balance…</p>;
  const rows = balances.data.balances.filter((b) => b.allowed > 0 || b.used > 0 || b.pending > 0);
  return (
    <section className="grid gap-3" aria-label="Leave balance">
      <div>
        <h3 className="font-semibold">Leave balance</h3>
        <p className="text-sm text-muted-foreground">Leave year {balances.data.year.from} to {balances.data.year.to}. Week-offs and holidays inside a leave cost no leave.</p>
      </div>
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {rows.map((b) => (
          <li key={b.type} className="stat-tile min-w-0 p-4">
            <p className="truncate text-sm text-muted-foreground">{LEAVE_NAMES[b.type] ?? b.type} leave</p>
            <p className="numeral mt-2 text-2xl">{b.allowed > 0 ? b.left : b.used}<span className="text-sm font-normal text-muted-foreground">{b.allowed > 0 ? ` of ${b.allowed} left` : " taken"}</span></p>
            <p className="mt-1 truncate text-xs text-muted-foreground">{b.used} used{b.pending > 0 ? ` · ${b.pending} waiting` : ""}</p>
          </li>
        ))}
      </ul>
      {rows.length === 0 && <p className="empty-state text-sm text-muted-foreground">No leave allowance is set yet.</p>}
    </section>
  );
}
