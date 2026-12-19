import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SOCIAL_WORK_TYPES, socialWorkApi, socialWorkType, type SocialBoard, type SocialMonthCounts, type SocialMonthTargets, type SocialMonthly, type SocialTask } from "@/lib/crm/social";
import { PlanMonthDialog } from "./PlanMonthDialog";
import { duration, field, label, select } from "./shared";

export interface MonthFilters { month: string; person: string; work: string; type: string }

const STAGE_TEXT: Record<string, string> = { completed: "Completed", under_review: "Under review", in_progress: "In progress", pending: "Pending" };
const hours = (seconds: number) => `${(seconds / 3600).toFixed(1)} h`;
const dueDay = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" });

function Bar({ percent, name }: { percent: number; name: string }) {
  return <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={name}><div className="h-full bg-primary" style={{ width: `${percent}%` }} /></div>;
}

function Counts({ totals }: { totals: SocialMonthCounts }) {
  const tiles: [string, string | number][] = [
    ["Total assigned", totals.total], ["Completed", totals.completed], ["In progress", totals.inProgress], ["Pending", totals.pending],
    ["Under review", totals.underReview], ["Overdue", totals.overdue], ["Completion", `${totals.percent}%`], ["Working hours", hours(totals.workedSeconds)],
  ];
  return (
    <div className="grid gap-3">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map(([title, value]) => <div key={title} className="rounded-xl border bg-card p-4"><dt className="text-sm text-muted-foreground">{title}</dt><dd className="mt-1 text-2xl font-semibold">{value}</dd></div>)}
      </dl>
      <Bar percent={totals.percent} name="Monthly completion" />
    </div>
  );
}

function Targets({ targets }: { targets: SocialMonthTargets }) {
  const rows: [string, string, number, number, number][] = [
    ["Employee work", "Completed", targets.work.assigned, targets.work.completed, targets.work.remaining],
    ["Platform publishing", "Published", targets.publishing.assigned, targets.publishing.published, targets.publishing.remaining],
  ];
  return (
    <section className="grid gap-2" aria-label="Monthly targets">
      <h3 className="font-semibold">Monthly targets</h3>
      <p className="text-sm text-muted-foreground">Counted automatically. Work counts when it is approved; a post counts only after the platform confirms it is published, once per platform.</p>
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[28rem] text-sm">
          <thead><tr className="border-b text-left text-muted-foreground">{["Target", "Assigned", "Done", "Remaining"].map((h) => <th key={h} className="p-3 font-medium">{h}</th>)}</tr></thead>
          <tbody>
            {rows.map(([name, done, assigned, count, remaining]) => (
              <tr key={name} className="border-b last:border-0">
                <th scope="row" className="p-3 text-left font-medium">{name}</th>
                <td className="p-3">{assigned}</td><td className="p-3">{count} {done.toLowerCase()}</td><td className="p-3 font-semibold">{remaining}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Employees({ data, onPick }: { data: SocialMonthly; onPick: (id: string) => void }) {
  return (
    <section className="grid gap-2" aria-label="Progress per employee">
      <h3 className="font-semibold">Progress per employee</h3>
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[44rem] text-sm">
          <thead><tr className="border-b text-left text-muted-foreground">{["Employee", "Assigned", "Completed", "In progress", "Pending", "Under review", "Overdue", "Completion", "Working hours"].map((h) => <th key={h} className="p-3 font-medium">{h}</th>)}</tr></thead>
          <tbody>
            {data.employees.map((e) => (
              <tr key={e.id} className="border-b last:border-0">
                <th scope="row" className="p-3 text-left font-medium"><button type="button" className="underline-offset-2 hover:underline" onClick={() => onPick(e.id)}>{e.name}</button></th>
                <td className="p-3">{e.total}</td><td className="p-3">{e.completed}</td><td className="p-3">{e.inProgress}</td><td className="p-3">{e.pending}</td><td className="p-3">{e.underReview}</td><td className="p-3">{e.overdue}</td>
                <td className="p-3 font-semibold">{e.percent}%</td><td className="p-3">{hours(e.workedSeconds)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function TaskRows({ data, showEmployee, openable, onOpen }: { data: SocialMonthly; showEmployee: boolean; openable: SocialTask[]; onOpen: (task: SocialTask) => void }) {
  return (
    <section className="grid gap-2" aria-label="Task-wise progress">
      <h3 className="font-semibold">Task-wise progress</h3>
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[52rem] text-sm">
          <thead><tr className="border-b text-left text-muted-foreground">{["Task", ...(showEmployee ? ["Employee"] : []), "Category", "Work type", "Deadline", "Progress", "Published", "Steps", "Time worked"].map((h) => <th key={h} className="p-3 font-medium">{h}</th>)}</tr></thead>
          <tbody>
            {data.tasks.map((t) => {
              const task = openable.find((o) => o.id === t.id);
              return (
                <tr key={t.id} className="border-b last:border-0">
                  <th scope="row" className="max-w-64 p-3 text-left font-medium">{task ? <button type="button" className="block max-w-full truncate underline underline-offset-2" onClick={() => onOpen(task)}>{t.title}</button> : <span className="block truncate">{t.title}</span>}</th>
                  {showEmployee && <td className="p-3">{t.assignee ?? "Former employee"}</td>}
                  <td className="p-3">{label(t.category)}</td>
                  <td className="p-3 whitespace-nowrap">{socialWorkType(t.workType)}</td>
                  <td className="p-3 whitespace-nowrap">{dueDay(t.deadline)}</td>
                  <td className="p-3">{STAGE_TEXT[t.stage] ?? label(t.stage)}{t.stage !== "completed" && t.status !== "assigned" && t.status !== "in_progress" ? ` · ${label(t.status)}` : ""}{t.overdue && <span className="ml-2 rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive">Overdue</span>}</td>
                  <td className="p-3">{t.posts ? `${t.published}/${t.posts}` : "—"}</td>
                  <td className="p-3">{t.stepsTotal ? `${t.stepsDone}/${t.stepsTotal}` : "—"}</td>
                  <td className="p-3 whitespace-nowrap">{duration(t.workedSeconds)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!data.tasks.length && <p className="text-sm text-muted-foreground">No task is due in this month for this selection.</p>}
    </section>
  );
}

/** The month's assigned work and its progress: an employee's own, a Manager's reporting employees, the Head's department.
 * A task belongs to the month of its deadline; the server decides whose tasks are counted. */
export function MonthlyProgress({ board, filters, onFilters, onOpen, onPlanned }: { board: SocialBoard; filters: MonthFilters; onFilters: (next: MonthFilters) => void; onOpen: (task: SocialTask) => void; onPlanned: () => Promise<void> }) {
  const [planning, setPlanning] = useState(false);
  const person = board.canManage && board.people.some((p) => p.id === filters.person) ? filters.person : "";
  const work = filters.work === "marketing" || filters.work === "social_media" ? filters.work : "";
  const type = SOCIAL_WORK_TYPES.some(([key]) => key === filters.type) ? filters.type : "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(filters.month) ? filters.month : "";
  const report = useQuery({
    queryKey: ["social-monthly", month, person, work, type],
    queryFn: () => socialWorkApi.monthly({ ...(month ? { month } : {}), ...(person ? { userId: person } : {}), ...(work ? { category: work } : {}), ...(type ? { workType: type } : {}) }),
    refetchInterval: 60000,
  });
  const data = report.data;
  const shown = month || data?.month || "";
  return (
    <section className="grid gap-4" aria-label="Monthly plan">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <h2 className="font-semibold">{board.canManage ? "Monthly plan & progress" : "My month"}</h2>
        {board.canManage && <Button type="button" size="sm" onClick={() => setPlanning(true)}><CalendarPlus className="size-4" />Plan the month</Button>}
      </div>
      <p className="text-sm text-muted-foreground">A task belongs to the month of its deadline. It counts as completed once the work is approved, so a publishing delay never holds progress back. Completion is completed tasks out of assigned tasks.</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className={field}>Month<Input type="month" value={shown} onChange={(e) => onFilters({ month: e.target.value, person, work, type })} /></label>
        {board.canManage && <label className={field}>Employee<select className={select} value={person} onChange={(e) => onFilters({ month, person: e.target.value, work, type })}><option value="">All employees</option>{board.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
        <label className={field}>Category<select className={select} value={work} onChange={(e) => onFilters({ month, person, work: e.target.value, type })}><option value="">Marketing & Social Media</option><option value="marketing">Marketing</option><option value="social_media">Social Media</option></select></label>
        <label className={field}>Work type<select className={select} value={type} onChange={(e) => onFilters({ month, person, work, type: e.target.value })}><option value="">All work types</option>{SOCIAL_WORK_TYPES.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
      </div>
      {report.isError && <p role="alert" className="text-sm text-destructive">{report.error.message}</p>}
      {!data && !report.isError && <p className="loading-state text-sm text-muted-foreground">Loading the month…</p>}
      {data && <>
        <Counts totals={data.totals} />
        <Targets targets={data.targets} />
        {board.canManage && !person && data.employees.length > 0 && <Employees data={data} onPick={(id) => onFilters({ month, person: id, work, type })} />}
        <TaskRows data={data} showEmployee={board.canManage} openable={board.tasks} onOpen={onOpen} />
      </>}
      {board.canManage && <PlanMonthDialog board={board} month={shown} open={planning} onOpenChange={setPlanning} onPlanned={onPlanned} />}
    </section>
  );
}
