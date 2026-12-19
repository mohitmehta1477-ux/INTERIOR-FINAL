import { Send } from "lucide-react";
import type { SocialTask } from "@/lib/crm/social";
import { TaskBadges } from "./TaskBoard";
import { READY_TO_PUBLISH, label, statusText, when } from "./shared";

/** Task cards for one list; opening a card shows the task window, where every step is checked by the server.
 * With `onPublish`, a card whose work is approved carries a Publish button that opens the task at its publishing form. */
export function TaskGrid({ tasks, onOpen, onPublish, empty }: { tasks: SocialTask[]; onOpen: (task: SocialTask) => void; onPublish?: (task: SocialTask) => void; empty: string }) {
  if (!tasks.length) return <p className="empty-state">{empty}</p>;
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {tasks.map((t) => (
        <button type="button" key={t.id} onClick={() => (onPublish && READY_TO_PUBLISH.includes(t.status) ? onPublish(t) : onOpen(t))} className="panel-interactive min-w-0 p-5 text-left ring-ring focus-visible:ring-2">
          <div className="flex justify-between gap-2 text-xs"><span className="rounded-full bg-primary/10 px-2 py-1 text-primary">{label(t.category)}</span><span className="text-muted-foreground">{label(t.priority)}</span></div>
          <h3 className="mt-4 truncate text-lg font-semibold">{t.title}</h3>
          <p className="mt-1 truncate text-sm text-muted-foreground">{t.assignee}</p>
          <p className="mt-4 text-sm">{statusText(t.status)} · {t.delivered}/{t.target} units</p>
          <p className="mt-2 text-xs text-muted-foreground">Due {when(t.deadline)}</p>
          <TaskBadges task={t} />
          {onPublish && READY_TO_PUBLISH.includes(t.status) && <span className="mt-4 inline-flex items-center gap-2 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"><Send className="size-4" />{t.status === "approved" ? "Publish" : "Open publishing"}</span>}
        </button>
      ))}
    </div>
  );
}
