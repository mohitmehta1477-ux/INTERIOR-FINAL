import type { SocialTask } from "@/lib/crm/social";
import { duration, isOverdue, label } from "./shared";

const COLUMNS: { title: string; statuses: string[] }[] = [
  { title: "Assigned", statuses: ["assigned"] },
  { title: "In progress", statuses: ["in_progress", "revision_required"] },
  { title: "In review", statuses: ["submitted", "under_review", "head_review"] },
  { title: "Approved", statuses: ["approved", "scheduled"] },
  { title: "Published / done", statuses: ["published", "completed"] },
];
const SHOOT: Record<string, string> = { pending: "Shoot pending", shooting: "Shooting", footage_uploaded: "Footage ready" };

/** Small labels that tell at a glance what a task is waiting for. */
export function TaskBadges({ task }: { task: SocialTask }) {
  const badges = [
    task.needs_shoot && task.shoot_status ? (SHOOT[task.shoot_status] ?? label(task.shoot_status)) : null,
    task.blocked_title && !["approved", "scheduled", "published", "completed"].includes(task.blocked_status ?? "") ? `Waits for: ${task.blocked_title}` : null,
    task.subtasks_total ? `Steps ${task.subtasks_done}/${task.subtasks_total}` : null,
    task.tracked_seconds ? `${task.running ? "● " : ""}${duration(task.tracked_seconds)}` : null,
    task.deadline_requests ? "Deadline request" : null,
  ].filter((b): b is string => Boolean(b));
  if (!badges.length) return null;
  return (
    <ul className="mt-3 flex flex-wrap gap-1">
      {badges.map((b) => <li key={b} className="max-w-full truncate rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{b}</li>)}
    </ul>
  );
}

/** Every visible task in columns by stage. Stages change through the task window, where each step is checked. */
export function TaskBoard({ tasks, now, onOpen }: { tasks: SocialTask[]; now: number; onOpen: (task: SocialTask) => void }) {
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5" aria-label="Task board">
      {COLUMNS.map((column) => {
        const items = tasks.filter((t) => column.statuses.includes(t.status));
        return (
          <section key={column.title} className="grid min-w-0 grid-cols-1 content-start gap-2 rounded-xl border bg-muted/40 p-3">
            <h2 className="text-sm font-semibold">{column.title} · {items.length}</h2>
            {items.map((t) => {
              const late = isOverdue(t, now);
              return (
                <button type="button" key={t.id} onClick={() => onOpen(t)} className="min-w-0 rounded-lg border bg-card p-3 text-left ring-ring transition-shadow hover:shadow-md focus-visible:ring-2">
                  <p className="truncate text-sm font-medium">{t.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{t.assignee} · {label(t.priority)}</p>
                  <p className={late ? "mt-1 text-xs font-medium text-destructive" : "mt-1 text-xs text-muted-foreground"}>{column.statuses.length > 1 ? `${label(t.status)} · ` : ""}due {new Date(t.deadline).toLocaleDateString()}</p>
                  <TaskBadges task={t} />
                </button>
              );
            })}
            {!items.length && <p className="text-xs text-muted-foreground">Nothing here.</p>}
          </section>
        );
      })}
    </div>
  );
}
