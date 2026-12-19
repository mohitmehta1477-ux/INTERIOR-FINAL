import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toText } from "@/lib/checked";
import { socialWorkApi, type SocialBoard, type SocialPlanning, type SocialTarget, type SocialTask } from "@/lib/crm/social";
import { MonthlyProgress, type MonthFilters } from "./MonthlyProgress";
import { field, label, onError, select, when } from "./shared";

const PERIODS = ["daily", "weekly", "monthly"] as const;
const PERIOD_TEXT: Record<string, string> = { daily: "Today", weekly: "This week", monthly: "This month" };

function TargetRow({ target }: { target: SocialTarget }) {
  const share = target.units ? Math.min(100, Math.round((target.achieved / target.units) * 100)) : 0;
  return (
    <li className="grid gap-1 text-sm">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3"><span className="truncate">{PERIOD_TEXT[target.period] ?? label(target.period)}</span><span className="shrink-0 font-medium">{target.achieved}/{target.units} units</span></div>
      <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={share} aria-valuemin={0} aria-valuemax={100} aria-label={`${PERIOD_TEXT[target.period] ?? target.period} target`}><div className="h-full bg-primary" style={{ width: `${share}%` }} /></div>
    </li>
  );
}

function Targets({ planning }: { planning: SocialPlanning }) {
  const people = [...new Map(planning.targets.map((t) => [t.userId, t.name])).entries()];
  if (!people.length) return <p className="text-sm text-muted-foreground">{planning.canManage ? "No targets set yet." : "Your manager has not set a target for you yet."}</p>;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {people.map(([id, name]) => (
        <article key={id} className="grid gap-2 rounded-xl border bg-card p-4">
          <h3 className="truncate font-medium">{name}</h3>
          <ul className="grid gap-2">{PERIODS.map((p) => planning.targets.find((t) => t.userId === id && t.period === p)).filter((t): t is SocialTarget => Boolean(t)).map((t) => <TargetRow key={t.period} target={t} />)}</ul>
        </article>
      ))}
    </div>
  );
}

/** The monthly plan with its progress, repeating work and employee targets. Head and Manager set them; an employee sees their own month and targets. */
export function PlanningPanel({ board, filters, onFilters, onOpen, onPlanned }: { board: SocialBoard; filters: MonthFilters; onFilters: (next: MonthFilters) => void; onOpen: (task: SocialTask) => void; onPlanned: () => Promise<void> }) {
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const planning = useQuery({ queryKey: ["social-planning"], queryFn: socialWorkApi.planning });
  const work = useMutation({
    mutationFn: (input: { data: Record<string, unknown>; done: string }) => socialWorkApi.work(input.data),
    onSuccess: async (_result, input) => { await qc.invalidateQueries({ queryKey: ["social-planning"] }); toast.success(input.done); setAdding(false); },
    onError,
  });
  const month = <MonthlyProgress board={board} filters={filters} onFilters={onFilters} onOpen={onOpen} onPlanned={onPlanned} />;
  if (planning.isError) return <div className="grid gap-6">{month}<p role="alert" className="text-sm text-destructive">{planning.error.message}</p></div>;
  if (!planning.data) return <div className="grid gap-6">{month}<p className="loading-state text-sm text-muted-foreground">Loading targets…</p></div>;
  const data = planning.data;
  const people = board.people.filter((p) => p.id !== board.userId);
  return (
    <div className="grid gap-6">
      {month}
      <section className="grid gap-3" aria-label="Targets">
        <h2 className="font-semibold">Targets</h2>
        <p className="text-sm text-muted-foreground">Units count automatically from the work approved since the start of the day, week (Monday) and month, India time.</p>
        <Targets planning={data} />
        {data.canManage && (
          <form className="grid gap-3 rounded-xl border p-4 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); work.mutate({ data: { op: "set-target", userId: toText(f.get("userId")), period: toText(f.get("period")), units: Number(f.get("units")) }, done: "Target saved" }); }}>
            <label className={field}>Employee<select name="userId" required className={select}><option value="">Select employee</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label className={field}>Period<select name="period" className={select}>{PERIODS.map((p) => <option key={p} value={p}>{label(p)}</option>)}</select></label>
            <label className={field}>Units (0 removes it)<Input name="units" type="number" min={0} max={100000} defaultValue={1} required /></label>
            <Button className="self-end" disabled={work.isPending}>Save target</Button>
          </form>
        )}
      </section>
      {data.canManage && (
        <section className="grid gap-3" aria-label="Repeating work">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3"><h2 className="font-semibold">Repeating work</h2><Button type="button" variant="outline" size="sm" onClick={() => setAdding((v) => !v)}>{adding ? "Close" : "Add repeating work"}</Button></div>
          <p className="text-sm text-muted-foreground">A new task is assigned automatically each time it is due. Switching one back on never creates the runs it missed.</p>
          {adding && (
            <form className="grid gap-3 rounded-xl border p-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const text = (n: string) => toText(f.get(n) ?? "").trim(); work.mutate({ data: { op: "save-recurring", title: text("title"), category: text("category"), priority: text("priority"), instructions: text("instructions"), target: Number(text("target")), assigneeId: text("assigneeId"), frequency: text("frequency"), firstRun: new Date(text("firstRun")).toISOString(), durationHours: Number(text("durationHours")) }, done: "Repeating work saved" }); }}>
              <label className={field}>Task title<Input name="title" required minLength={3} maxLength={200} /></label>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className={field}>Employee<select name="assigneeId" required className={select}><option value="">Select employee</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                <label className={field}>Work category<select name="category" className={select}><option value="social_media">Social Media</option><option value="marketing">Marketing</option></select></label>
                <label className={field}>Priority<select name="priority" className={select} defaultValue="medium">{["low", "medium", "high", "urgent"].map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></label>
                <label className={field}>Repeats<select name="frequency" className={select}>{PERIODS.map((p) => <option key={p} value={p}>{label(p)}</option>)}</select></label>
                <label className={field}>First task on<Input name="firstRun" type="datetime-local" required /></label>
                <label className={field}>Hours to finish each one<Input name="durationHours" type="number" min={1} max={720} defaultValue={8} required /></label>
                <label className={field}>Target units<Input name="target" type="number" min={1} max={10000} defaultValue={1} required /></label>
              </div>
              <label className={field}>Instructions<Textarea name="instructions" required minLength={3} maxLength={8000} /></label>
              <div><Button disabled={work.isPending}>Save repeating work</Button></div>
            </form>
          )}
          <ul className="grid gap-2">
            {data.recurring.map((r) => (
              <li key={r.id} className="grid gap-2 rounded-xl border bg-card p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="min-w-0">
                  <p className="truncate font-medium">{r.title}</p>
                  <p className="truncate text-sm text-muted-foreground">{r.assignee ?? "Employee removed"} · {label(r.frequency)} · {r.target} unit{r.target === 1 ? "" : "s"} · {r.durationHours} h each</p>
                  <p className="text-xs text-muted-foreground">{r.active ? `Next task ${when(r.nextRun)}` : "Switched off"}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" disabled={work.isPending} onClick={() => work.mutate({ data: { op: "set-recurring", recurringId: r.id, active: !r.active }, done: r.active ? "Switched off" : "Switched on" })}>{r.active ? "Switch off" : "Switch on"}</Button>
                  <Button type="button" size="sm" variant="ghost" disabled={work.isPending} onClick={() => work.mutate({ data: { op: "delete-recurring", recurringId: r.id }, done: "Removed" })}>Remove</Button>
                </div>
              </li>
            ))}
          </ul>
          {!data.recurring.length && <p className="text-sm text-muted-foreground">No repeating work yet.</p>}
        </section>
      )}
    </div>
  );
}
