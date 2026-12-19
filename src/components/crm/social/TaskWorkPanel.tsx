import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pause, Play, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { socialWorkApi, type SocialExtras, type SocialTask } from "@/lib/crm/social";
import { MediaUploader } from "./MediaUploader";
import { duration, field, label, onError, when } from "./shared";

const CLOSED = ["approved", "scheduled", "published", "completed"];
const SHOOT_TEXT: Record<string, string> = { pending: "Shoot not started", shooting: "Shoot in progress", footage_uploaded: "Raw footage handed over" };
type Run = (data: Record<string, unknown>, done?: string) => void;

function ShootSection({ task, extras, busy, run, onUploaded }: { task: SocialTask; extras: SocialExtras; busy: boolean; run: Run; onUploaded: () => Promise<void> }) {
  const [link, setLink] = useState("");
  const [note, setNote] = useState("");
  const shoot = extras.shoot;
  if (!shoot) return null;
  const open = shoot.mine && ["pending", "shooting"].includes(shoot.status);
  return (
    <section className="grid gap-2 rounded-lg border p-3" aria-label="Video shoot">
      <h3 className="font-semibold">Video shoot</h3>
      <p className="text-sm">{SHOOT_TEXT[shoot.status] ?? label(shoot.status)} · Videographer: {shoot.videographer ?? "not set"}{shoot.location ? ` · ${shoot.location}` : ""}</p>
      {shoot.footageUrl && <a href={shoot.footageUrl} target="_blank" rel="noreferrer" className="text-sm underline">Open raw footage link</a>}
      {shoot.footageAt && <p className="text-xs text-muted-foreground">Handed over {when(shoot.footageAt)}</p>}
      {shoot.status !== "footage_uploaded" && !shoot.mine && <p className="text-xs text-muted-foreground">Work on this task starts after the Videographer hands over the raw footage.</p>}
      {open && (
        <div className="grid gap-2">
          {shoot.status === "pending" && <div><Button type="button" size="sm" disabled={busy} onClick={() => run({ op: "shoot-start", id: task.id }, "Shoot started")}>Start shoot</Button></div>}
          <MediaUploader taskId={task.id} kind="footage" title="Upload raw footage" onUploaded={() => { void onUploaded(); toast.success("Footage file added"); }} />
          <label className={field}>Or a link to where the footage is kept<Input type="url" placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} /></label>
          <label className={field}>Note for the editor<Textarea value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} /></label>
          <div><Button type="button" size="sm" disabled={busy} onClick={() => run({ op: "shoot-done", id: task.id, note, ...(link ? { footageUrl: link } : {}) }, "Raw footage handed over")}>Hand over raw footage</Button></div>
        </div>
      )}
    </section>
  );
}

function StepsSection({ task, extras, busy, run }: { task: SocialTask; extras: SocialExtras; busy: boolean; run: Run }) {
  const [title, setTitle] = useState("");
  const [after, setAfter] = useState(false);
  const canEdit = extras.canManage && !CLOSED.includes(task.status);
  if (!extras.subtasks.length && !canEdit) return null;
  const canTick = extras.isAssignee && task.status === "in_progress";
  return (
    <section className="grid gap-2 rounded-lg border p-3" aria-label="Steps">
      <h3 className="font-semibold">Steps · {extras.subtasks.filter((s) => s.done).length}/{extras.subtasks.length} done</h3>
      <ul className="grid gap-1">
        {extras.subtasks.map((step) => (
          <li key={step.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-sm">
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-1" checked={step.done} disabled={busy || !canTick || (!step.done && !step.open)} onChange={(e) => run({ op: "subtask-toggle", id: task.id, subtaskId: step.id, done: e.target.checked })} />
              <span className={step.done ? "text-muted-foreground line-through" : ""}>{step.title}{step.afterPrevious && !step.done && !step.open ? " · after the earlier steps" : ""}</span>
            </label>
            {canEdit && <Button type="button" variant="ghost" size="icon" aria-label={`Remove step ${step.title}`} disabled={busy} onClick={() => run({ op: "subtask-remove", id: task.id, subtaskId: step.id })}><Trash2 className="size-4" /></Button>}
          </li>
        ))}
      </ul>
      {extras.isAssignee && task.status === "in_progress" && extras.subtasks.some((s) => !s.done) && <p className="text-xs text-muted-foreground">Finish every step before submitting the work.</p>}
      {canEdit && extras.subtasks.length < 30 && (
        <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); run({ op: "subtask-add", id: task.id, title, afterPrevious: after }); setTitle(""); setAfter(false); }}>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2"><Input aria-label="New step" placeholder="Add a step" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} /><Button variant="outline" disabled={busy || !title.trim()}>Add step</Button></div>
          {extras.subtasks.length > 0 && <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={after} onChange={(e) => setAfter(e.target.checked)} />Only after the earlier steps are done</label>}
        </form>
      )}
    </section>
  );
}

function DeadlineSection({ task, extras, busy, run }: { task: SocialTask; extras: SocialExtras; busy: boolean; run: Run }) {
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [decision, setDecision] = useState("");
  const pending = extras.deadlineRequests.find((r) => r.status === "pending");
  const canAsk = (extras.isAssignee || extras.shoot?.mine === true) && !CLOSED.includes(task.status) && !pending;
  if (!extras.deadlineRequests.length && !canAsk) return null;
  return (
    <section className="grid gap-2 rounded-lg border p-3" aria-label="Deadline requests">
      <h3 className="font-semibold">Deadline requests</h3>
      {extras.deadlineRequests.map((r) => (
        <div key={r.id} className="grid gap-1 border-l-2 pl-3 text-sm">
          <p className="font-medium">{label(r.status)} · new deadline {when(r.requestedDeadline)}</p>
          <p className="text-xs text-muted-foreground">Asked by {r.requestedBy ?? "—"} on {when(r.createdAt)}{r.decidedBy ? ` · decided by ${r.decidedBy}` : ""}</p>
          <p className="whitespace-pre-wrap">{r.reason}</p>
          {r.decisionNote && <p className="whitespace-pre-wrap text-muted-foreground">{r.decisionNote}</p>}
        </div>
      ))}
      {pending && extras.canManage && (
        <div className="grid gap-2">
          <label className={field}>Note for the employee (optional)<Input value={decision} maxLength={2000} onChange={(e) => setDecision(e.target.value)} /></label>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={busy} onClick={() => run({ op: "decide-deadline", id: task.id, requestId: pending.id, approve: true, note: decision }, "Deadline extended")}>Approve new deadline</Button>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => run({ op: "decide-deadline", id: task.id, requestId: pending.id, approve: false, note: decision }, "Request declined")}>Decline</Button>
          </div>
        </div>
      )}
      {canAsk && (
        <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); run({ op: "request-deadline", id: task.id, deadline: new Date(date).toISOString(), reason }, "Request sent to your manager"); setDate(""); setReason(""); }}>
          <label className={field}>Ask for a later deadline<Input type="datetime-local" required value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className={field}>Reason<Textarea required minLength={3} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <div><Button size="sm" variant="outline" disabled={busy || !date || reason.trim().length < 3}>Send request</Button></div>
        </form>
      )}
    </section>
  );
}

/** Inside the task window: the shoot, what the task waits on, its steps, tracked time and deadline requests. */
export function TaskWorkPanel({ task }: { task: SocialTask }) {
  const qc = useQueryClient();
  const extras = useQuery({ queryKey: ["social-extras", task.id], queryFn: () => socialWorkApi.extras(task.id) });
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["social-extras", task.id] });
    await qc.invalidateQueries({ queryKey: ["social-board"] });
    await qc.invalidateQueries({ queryKey: ["social-detail", task.id] });
  };
  const work = useMutation({
    mutationFn: (input: { data: Record<string, unknown>; done?: string }) => socialWorkApi.work(input.data),
    onSuccess: async (_result, input) => { await refresh(); if (input.done) toast.success(input.done); },
    onError,
  });
  const run: Run = (data, done) => work.mutate(done ? { data, done } : { data });
  if (extras.isError) return <p role="alert" className="text-sm text-destructive">{extras.error.message}</p>;
  if (!extras.data) return <p className="loading-state text-sm text-muted-foreground">Loading task details…</p>;
  const data = extras.data;
  const timer = data.isAssignee && task.status === "in_progress";
  return (
    <div className="grid gap-3">
      {data.blocker && !CLOSED.includes(data.blocker.status) && <p className="rounded-lg border border-dashed p-3 text-sm">Waits for “{data.blocker.title}” ({label(data.blocker.status)}). This work can start once that task is approved.</p>}
      {data.canManage && task.status !== "completed" && (
        <section className="grid gap-2 rounded-lg border p-3" aria-label="Reference files">
          <h3 className="font-semibold">Reference files</h3>
          <MediaUploader taskId={task.id} kind="brief" title="Add reference files for the employee" onUploaded={() => { void refresh(); toast.success("Reference file added"); }} />
        </section>
      )}
      <ShootSection task={task} extras={data} busy={work.isPending} run={run} onUploaded={refresh} />
      <StepsSection task={task} extras={data} busy={work.isPending} run={run} />
      {(data.time.entries.length > 0 || timer) && (
        <section className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border p-3" aria-label="Time tracking">
          <div><h3 className="font-semibold">Time worked · {duration(data.time.seconds)}</h3><p className="text-xs text-muted-foreground">{data.time.running ? "Clock is running" : "Clock is stopped"} · {data.time.entries.length} session{data.time.entries.length === 1 ? "" : "s"}</p></div>
          {timer && (data.time.running
            ? <Button type="button" size="sm" variant="outline" disabled={work.isPending} onClick={() => run({ op: "pause", id: task.id }, "Paused")}><Pause className="size-4" />Pause</Button>
            : <Button type="button" size="sm" disabled={work.isPending} onClick={() => run({ op: "resume", id: task.id }, "Resumed")}><Play className="size-4" />Resume</Button>)}
        </section>
      )}
      <DeadlineSection task={task} extras={data} busy={work.isPending} run={run} />
    </div>
  );
}
