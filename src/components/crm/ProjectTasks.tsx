import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Lock, Paperclip } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toText } from "@/lib/checked";

const STANDARD_TASKS = [
  "Client Brief",
  "Site Measurement",
  "Concept Design",
  "Space Planning",
  "Design Presentation",
  "3D Design",
  "Client Revision",
  "Material & Colour Selection",
  "Detailed Working Drawings",
  "Electrical & Lighting Design",
  "Ceiling Design",
  "Furniture/Joinery Details",
  "Flooring & Wall Details",
  "Final Design Documentation",
  "Design Handover",
  "Execution Team Handover",
];
import { Label } from "@/components/ui/label";
import { db } from "@/lib/crm/db";
import {
  completeProjectTask,
  confirmTaskDates,
  createProjectTask,
  listProjectTasks,
  setProjectTaskStatus,
} from "@/lib/tasks.functions";

const today = () => new Date().toISOString().slice(0, 10);
const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-IN") : "—");

function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.addEventListener("load", () => resolve(toText(r.result).split(",")[1] ?? ""));
    r.addEventListener("error", () => reject(r.error));
    r.readAsDataURL(file);
  });
}

/** Project tasks with locked start/end dates, an optional file and date-wise work entries. */
export function ProjectTasks({
  projectId,
  projectStart,
  projectEnd,
}: {
  projectId: string;
  projectStart: string | null;
  projectEnd: string | null;
}) {
  const qc = useQueryClient();
  const list = useServerFn(listProjectTasks);
  const create = useServerFn(createProjectTask);
  const setStatus = useServerFn(setProjectTaskStatus);
  const complete = useServerFn(completeProjectTask);
  const confirmDates = useServerFn(confirmTaskDates);
  const [draft, setDraft] = useState<Record<string, { s?: string; e?: string }>>({});

  const tasksQuery = useQuery({
    queryKey: ["project-tasks", projectId],
    queryFn: () => list({ data: { projectId } }),
  });
  const teamQuery = useQuery({ queryKey: ["team"], queryFn: () => db.listEmployees() });
  const nameOf = (id: string | null) =>
    (teamQuery.data ?? []).find((t) => t.id === id)?.full_name || "—";

  const [filter, setFilter] = useState<"all" | "todo" | "in_progress" | "done">("all");
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [start, setStart] = useState(projectStart ?? today());
  const [end, setEnd] = useState("");

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["project-tasks", projectId] });
    void qc.invalidateQueries({ queryKey: ["project-task-progress"] });
  };

  const createM = useMutation({
    mutationFn: async () => {
      return create({ data: { projectId, title, startDate: start, dueDate: end } });
    },
    onSuccess: () => {
      setTitle("");
      setEnd("");
      setOpen(false);
      refresh();
      toast.success("Task created. Dates are now locked.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const completeM = useMutation({
    mutationFn: async (v: { taskId: string; file: File }) => {
      if (v.file.size > 10 * 1024 * 1024) throw new Error("The file must not exceed 10 MB.");
      return complete({
        data: {
          taskId: v.taskId,
          file: { name: v.file.name, type: v.file.type, dataBase64: await readFile(v.file) },
        },
      });
    },
    onSuccess: () => {
      refresh();
      toast.success("Task completed.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const datesM = useMutation({
    mutationFn: (v: { taskId: string; startDate: string; dueDate: string }) =>
      confirmDates({ data: v }),
    onSuccess: () => {
      refresh();
      toast.success("Dates confirmed and locked.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const statusM = useMutation({
    mutationFn: (v: { taskId: string; status: "todo" | "in_progress" }) => setStatus({ data: v }),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  const canCreate = tasksQuery.data?.canCreate ?? false;
  const tasks = (tasksQuery.data?.items ?? []) as {
    id: string;
    title: string;
    description: string | null;
    deliverable: string | null;
    order: number | null;
    assignedTo: string | null;
    startDate: string | null;
    dueDate: string | null;
    status: string;
    datesLocked: boolean;
    attachmentName: string | null;
    attachmentUrl: string | null;
    logs: { id: string; userId: string; date: string; note: string }[];
  }[];

  const filtered = filter === "all" ? tasks : tasks.filter((t) => t.status === filter);

  return (
    <section className="border-border mt-5 border-t pt-4">
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow">Tasks</p>
        {canCreate && (
          <Button
            size="sm"
            variant={open ? "ghost" : "outline"}
            onClick={() =>
              projectEnd
                ? setOpen((o) => !o)
                : toast.error("Set the project's planned completion date first.")
            }
          >
            {open ? "Close" : "Create task"}
          </Button>
        )}
      </div>

      {open && (
        <form
          className="mt-3 grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (title.trim().length < 2) return void toast.error("Enter a task name.");
            if (!start || !end) return void toast.error("Select both start and end dates.");
            if (end < start) return void toast.error("The end date cannot precede the start date.");
            if ((projectStart && start < projectStart) || (projectEnd && end > projectEnd))
              return void toast.error(
                "Task dates must be within the project's start and completion dates.",
              );
            if (
              !window.confirm("Start and end dates cannot be changed after saving. Continue?")
            )
              return;
            createM.mutate();
          }}
        >
          <div className="sm:col-span-2">
            <Label className="text-xs">Task</Label>
            <select
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">Select task…</option>
              {STANDARD_TASKS.map((t, i) => (
                <option key={t} value={t}>
                  {i + 1}. {t}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label className="text-xs">Start date</Label>
            <Input
              type="date"
              min={projectStart ?? undefined}
              max={projectEnd ?? undefined}
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </div>
          <div>
            <Label className="text-xs">End date</Label>
            <Input
              type="date"
              min={start}
              max={projectEnd ?? undefined}
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <Button type="submit" disabled={createM.isPending}>
              {createM.isPending ? "Saving…" : "Save task"}
            </Button>
          </div>
        </form>
      )}

      {tasks.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {(
            [
              ["all", "All"],
              ["todo", "To do"],
              ["in_progress", "In progress"],
              ["done", "Completed"],
            ] as const
          ).map(([key, label]) => {
            const count = key === "all" ? tasks.length : tasks.filter((t) => t.status === key).length;
            const active = filter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`hairline rounded-full border px-3 py-1 text-xs ${
                  active ? "bg-primary text-primary-foreground border-transparent" : "bg-card text-muted-foreground hover:bg-secondary"
                }`}
              >
                {label} ({count})
              </button>
            );
          })}
        </div>
      )}

      {!tasksQuery.isLoading && tasks.length === 0 && !open && (
        <p className="text-muted-foreground mt-3 text-sm">No tasks yet.</p>
      )}

      <ul className="mt-3 space-y-3">
        {filtered.map((t) => {
          const late = t.status !== "done" && t.dueDate && t.dueDate < today();
          return (
            <li key={t.id} className="border-border rounded-md border px-3 py-3 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium">
                    {t.order ? `${t.order}. ` : ""}
                    {t.title}
                  </p>
                  {t.description && (
                    <p className="text-muted-foreground text-xs">{t.description}</p>
                  )}
                  {t.deliverable && <p className="text-xs">Deliverable: {t.deliverable}</p>}
                  {!t.datesLocked && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <Input
                        type="date"
                        className="h-8 w-36 text-xs"
                        min={projectStart ?? undefined}
                        max={projectEnd ?? undefined}
                        value={draft[t.id]?.s ?? t.startDate ?? ""}
                        onChange={(e) =>
                          setDraft((d) => ({ ...d, [t.id]: { ...d[t.id], s: e.target.value } }))
                        }
                      />
                      <Input
                        type="date"
                        className="h-8 w-36 text-xs"
                        min={draft[t.id]?.s ?? t.startDate ?? undefined}
                        max={projectEnd ?? undefined}
                        value={draft[t.id]?.e ?? t.dueDate ?? ""}
                        onChange={(e) =>
                          setDraft((d) => ({ ...d, [t.id]: { ...d[t.id], e: e.target.value } }))
                        }
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={datesM.isPending}
                        onClick={() => {
                          const startDate = draft[t.id]?.s ?? t.startDate ?? "";
                          const dueDate = draft[t.id]?.e ?? t.dueDate ?? "";
                          if (!projectEnd)
                            return void toast.error(
                              "Set the project's planned completion date first.",
                            );
                          if (
                            !window.confirm(
                              "These dates cannot be changed after confirmation. Continue?",
                            )
                          )
                            return;
                          datesM.mutate({ taskId: t.id, startDate, dueDate });
                        }}
                      >
                        OK dates
                      </Button>
                    </div>
                  )}
                  <p
                    className={`mt-0.5 flex items-center gap-1 text-xs ${late ? "text-destructive" : "text-muted-foreground"}`}
                  >
                    {t.datesLocked && <Lock className="size-3" />} {fmt(t.startDate)} →{" "}
                    {fmt(t.dueDate)}
                    {late ? " · late" : ""}
                  </p>
                  {t.attachmentUrl && (
                    <a
                      href={t.attachmentUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-primary mt-1 inline-flex items-center gap-1 text-xs underline"
                    >
                      <Paperclip className="size-3" /> {t.attachmentName || "Attachment"}
                    </a>
                  )}
                </div>
                {t.status === "done" ? (
                  <span className="bg-primary text-primary-foreground rounded-full px-2.5 py-0.5 text-xs">
                    Done
                  </span>
                ) : (
                  <div className="flex items-center gap-2">
                    <select
                      className="hairline bg-card h-9 rounded-lg border px-2 text-xs"
                      value={t.status}
                      disabled={statusM.isPending}
                      onChange={(e) =>
                        statusM.mutate({
                          taskId: t.id,
                          status: e.target.value === "in_progress" ? "in_progress" : "todo",
                        })
                      }
                    >
                      <option value="todo">To do</option>
                      <option value="in_progress">In progress</option>
                    </select>
                    <label className="border-border bg-card hover:bg-secondary inline-flex h-9 cursor-pointer items-center gap-1 rounded-lg border px-3 text-xs">
                      <Paperclip className="size-3" />
                      {completeM.isPending ? "Uploading…" : "Upload & complete"}
                      <input
                        type="file"
                        className="hidden"
                        disabled={completeM.isPending}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = "";
                          if (f) completeM.mutate({ taskId: t.id, file: f });
                        }}
                      />
                    </label>
                  </div>
                )}
              </div>

              {t.logs.length > 0 && (
                <ul className="border-border mt-2 space-y-1 border-l pl-3 text-xs">
                  {t.logs.map((l) => (
                    <li key={l.id}>
                      <span className="text-muted-foreground">
                        {fmt(l.date)} · {nameOf(l.userId)}:
                      </span>{" "}
                      {l.note}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
