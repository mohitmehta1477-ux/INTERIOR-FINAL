import { useQuery } from "@tanstack/react-query";
import { socialWorkApi } from "@/lib/crm/social";
import { label, when } from "./shared";

/** The latest steps taken on the team's tasks, newest first. */
export function ActivityLog() {
  const activity = useQuery({ queryKey: ["social-activity"], queryFn: socialWorkApi.activity, refetchInterval: 30000 });
  if (activity.isError) return <p role="alert" className="text-sm text-destructive">{activity.error.message}</p>;
  if (!activity.data) return <p className="loading-state text-sm text-muted-foreground">Loading activity…</p>;
  if (!activity.data.events.length) return <p className="empty-state">No activity yet.</p>;
  return (
    <ul className="grid gap-2">
      {activity.data.events.map((e) => (
        <li key={e.id} className="grid gap-1 rounded-xl border bg-card p-4">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3"><p className="truncate font-medium">{label(e.action)} · {e.taskTitle}</p><span className="shrink-0 text-xs text-muted-foreground">{when(e.createdAt)}</span></div>
          <p className="truncate text-sm text-muted-foreground">{e.actor ?? "System"} · {label(e.category)}</p>
          {e.note && <p className="text-sm whitespace-pre-wrap">{e.note}</p>}
        </li>
      ))}
    </ul>
  );
}
