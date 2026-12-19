import type { SocialTask } from "@/lib/crm/social";
import { TaskGrid } from "./TaskGrid";
import { STATUSES, isOverdue, label, workDone } from "./shared";

/** One work type (Marketing or Social Media): how many tasks sit at each stage, and the tasks themselves. */
export function CategoryReport({ tasks, category, now, onOpen }: { tasks: SocialTask[]; category: string; now: number; onOpen: (task: SocialTask) => void }) {
  const mine = tasks.filter((t) => t.category === category);
  const overdue = mine.filter((t) => isOverdue(t, now)).length;
  // Only approved work counts: units handed in but not approved yet are not delivered.
  const units = mine.reduce((sum, t) => sum + (workDone(t.status) ? t.delivered : 0), 0);
  return (
    <div className="grid gap-4">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[["Tasks", mine.length], ["Approved", mine.filter((t) => workDone(t.status)).length], ["Overdue", overdue], ["Approved units", units]].map(([title, value]) => (
          <div key={title} className="rounded-xl border bg-card p-4"><dt className="text-sm text-muted-foreground">{title}</dt><dd className="mt-1 text-2xl font-semibold">{value}</dd></div>
        ))}
      </dl>
      <section className="grid gap-2" aria-label="Tasks by stage">
        <h3 className="font-semibold">By stage</h3>
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
          {STATUSES.map((s) => <div key={s} className="rounded-md bg-muted px-3 py-2"><dt className="truncate text-muted-foreground">{label(s)}</dt><dd className="font-semibold">{mine.filter((t) => t.status === s).length}</dd></div>)}
        </dl>
      </section>
      <TaskGrid tasks={mine} onOpen={onOpen} empty={`No ${label(category).toLowerCase()} work yet.`} />
    </div>
  );
}
