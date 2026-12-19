import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SocialTask } from "@/lib/crm/social";
import { isOverdue, label, workDone } from "./shared";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** A month of deadlines. Each task sits on the day it is due. */
export function MonthCalendar({ tasks, now, onOpen }: { tasks: SocialTask[]; now: number; onOpen: (task: SocialTask) => void }) {
  const today = new Date(now);
  const [month, setMonth] = useState({ year: today.getFullYear(), index: today.getMonth() });
  const first = new Date(month.year, month.index, 1);
  const days = new Date(month.year, month.index + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const cells: (Date | null)[] = [...Array.from({ length: lead }, () => null), ...Array.from({ length: days }, (_, i) => new Date(month.year, month.index, i + 1))];
  const byDay = new Map<string, SocialTask[]>();
  for (const t of tasks) {
    const key = dayKey(new Date(t.deadline));
    byDay.set(key, [...(byDay.get(key) ?? []), t]);
  }
  const move = (step: number) => setMonth((m) => { const d = new Date(m.year, m.index + step, 1); return { year: d.getFullYear(), index: d.getMonth() }; });
  const busyDays = cells.filter((d): d is Date => d !== null && byDay.has(dayKey(d)));
  const chip = (t: SocialTask) => (
    <button type="button" key={t.id} onClick={() => onOpen(t)} title={`${t.title} · ${t.assignee} · ${label(t.status)}`} className={`w-full truncate rounded px-1.5 py-0.5 text-left text-xs ring-ring focus-visible:ring-2 ${workDone(t.status) ? "bg-muted text-muted-foreground" : isOverdue(t, now) ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary"}`}>
      {t.title}
    </button>
  );
  return (
    <section className="grid gap-3" aria-label="Content calendar">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
        <Button type="button" variant="outline" size="icon" aria-label="Previous month" onClick={() => move(-1)}><ChevronLeft className="size-4" /></Button>
        <h2 className="text-center font-semibold">{first.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</h2>
        <Button type="button" variant="outline" size="icon" aria-label="Next month" onClick={() => move(1)}><ChevronRight className="size-4" /></Button>
      </div>
      <div className="hidden grid-cols-7 gap-1 md:grid">
        {WEEKDAYS.map((d) => <p key={d} className="px-1 text-xs font-medium text-muted-foreground">{d}</p>)}
        {cells.map((d, i) => d === null ? <div key={`blank-${i}`} /> : (
          <div key={dayKey(d)} className={`grid min-h-24 content-start gap-1 rounded-lg border p-1.5 ${dayKey(d) === dayKey(today) ? "border-primary" : ""}`}>
            <p className="text-xs text-muted-foreground">{d.getDate()}</p>
            {(byDay.get(dayKey(d)) ?? []).map(chip)}
          </div>
        ))}
      </div>
      <ul className="grid gap-2 md:hidden">
        {busyDays.map((d) => (
          <li key={dayKey(d)} className="grid gap-1 rounded-lg border p-3">
            <p className="text-sm font-medium">{d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</p>
            {(byDay.get(dayKey(d)) ?? []).map(chip)}
          </li>
        ))}
      </ul>
      {!busyDays.length && <p className="rounded-xl border p-6 text-center text-sm text-muted-foreground">No deadlines in this month.</p>}
    </section>
  );
}
