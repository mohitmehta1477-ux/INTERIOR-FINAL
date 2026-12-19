import type { SocialBoard, SocialTask } from "@/lib/crm/social";
import { isOverdue, workDone } from "./shared";

const REVIEW = ["submitted", "under_review", "head_review"];
const words = (value: string) => value.replaceAll("_", " ");

/** Head / Manager: every team member with their open, waiting, overdue and finished work and their score. */
export function TeamTracker({ board, now, onOpen }: { board: SocialBoard; now: number; onOpen: (task: SocialTask) => void }) {
  if (!board.people.length) return <p className="rounded-xl border p-6 text-sm text-muted-foreground">No one is onboarded into this team yet. HR adds them from Add employee.</p>;
  return (
    <section className="grid gap-3" aria-label="Team work tracking">
      <h2 className="font-semibold">Team tracking</h2>
      {board.people.map((person) => {
        const tasks = board.tasks.filter((t) => t.assignee_id === person.id);
        const open = tasks.filter((t) => !workDone(t.status));
        const overdue = open.filter((t) => isOverdue(t, now)).length;
        const score = board.employeePerformance.find((p) => p.id === person.id);
        const counts = [
          ["Open", open.length],
          ["Awaiting review", tasks.filter((t) => REVIEW.includes(t.status)).length],
          ["Overdue", overdue],
          ["Approved", tasks.length - open.length],
        ] as const;
        return (
          <article key={person.id} className="rounded-xl border bg-card p-4 grid gap-3">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3">
              <div className="min-w-0">
                <h3 className="font-medium truncate">{person.name}</h3>
                <p className="text-sm text-muted-foreground truncate">{person.designation || "No position set"}</p>
              </div>
              <strong className="shrink-0">{score ? `${score.total}/100` : "No work yet"}</strong>
            </div>
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
              {counts.map(([title, value]) => (
                <div key={title} className="rounded-md bg-muted px-3 py-2">
                  <dt className="text-muted-foreground">{title}</dt>
                  <dd className={title === "Overdue" && value > 0 ? "font-semibold text-destructive" : "font-semibold"}>{value}</dd>
                </div>
              ))}
            </dl>
            {open.length > 0 && (
              <ul className="grid gap-1">
                {open.map((t) => (
                  <li key={t.id}>
                    <button type="button" onClick={() => onOpen(t)} className="w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted focus-visible:ring-2 ring-ring grid grid-cols-[minmax(0,1fr)_auto] gap-3">
                      <span className="truncate">{t.title}</span>
                      <span className="shrink-0 text-muted-foreground capitalize">{words(t.status)} · due {new Date(t.deadline).toLocaleDateString()}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </article>
        );
      })}
    </section>
  );
}
