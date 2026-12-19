import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { hrApi, LEAVE_NAMES, WEEKDAYS, type HrPolicy } from "@/lib/crm/hr-payroll";
import { field } from "./shared";

const label = "grid gap-1 text-sm font-medium";
const number = (value: string) => (Number.isFinite(Number(value)) ? Number(value) : 0);

function PolicyForm({ saved, canEdit }: { saved: HrPolicy; canEdit: boolean }) {
  const qc = useQueryClient();
  const [policy, setPolicy] = useState(saved);
  const save = useMutation({ mutationFn: () => hrApi.savePolicy(policy), onSuccess: async () => { await qc.invalidateQueries({ queryKey: ["hr-policy"] }); await qc.invalidateQueries({ queryKey: ["attendance"] }); await qc.invalidateQueries({ queryKey: ["leaves"] }); await qc.invalidateQueries({ queryKey: ["payroll"] }); toast.success("Policy saved"); }, onError: (error) => toast.error(error.message) });
  const shift = (index: number, changes: Partial<HrPolicy["shifts"][number]>) => setPolicy((p) => ({ ...p, shifts: p.shifts.map((s, i) => (i === index ? { ...s, ...changes } : s)) }));
  return (
    <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <fieldset className="grid gap-3" disabled={!canEdit}>
        <legend className="text-sm font-semibold">Shift timings</legend>
        {policy.shifts.map((s, index) => (
          <div key={s.id} className="grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))_auto] sm:items-end">
            <label className={label}>Shift name<input className={field} required maxLength={80} value={s.name} onChange={(e) => shift(index, { name: e.target.value })} /></label>
            <label className={label}>Starts<input type="time" className={field} required value={s.start} onChange={(e) => shift(index, { start: e.target.value })} /></label>
            <label className={label}>Ends<input type="time" className={field} required value={s.end} onChange={(e) => shift(index, { end: e.target.value })} /></label>
            <label className={label}>Grace (minutes)<input type="number" min={0} max={240} className={field} value={s.graceMinutes} onChange={(e) => shift(index, { graceMinutes: Math.round(number(e.target.value)) })} /></label>
            {canEdit && policy.shifts.length > 1 && <Button type="button" variant="outline" size="icon" aria-label={`Remove ${s.name}`} onClick={() => setPolicy((p) => ({ ...p, shifts: p.shifts.filter((_, i) => i !== index) }))}><Trash2 className="size-4" /></Button>}
          </div>
        ))}
        {canEdit && <div><Button type="button" variant="outline" size="sm" onClick={() => setPolicy((p) => ({ ...p, shifts: [...p.shifts, { id: crypto.randomUUID(), name: "New shift", start: "09:30", end: "18:30", graceMinutes: 10 }] }))}><Plus className="size-4" />Add shift</Button></div>}
        <p className="text-xs text-muted-foreground">A check-in after the start plus the grace minutes is marked late. Each employee's shift is chosen in Payroll → Pay set-up; without one they follow the first shift.</p>
      </fieldset>
      <fieldset className="grid gap-2" disabled={!canEdit}>
        <legend className="text-sm font-semibold">Weekly off</legend>
        <div className="flex flex-wrap gap-2">
          {WEEKDAYS.map((name, day) => {
            const on = policy.weekOffs.includes(day);
            return <button type="button" key={name} aria-pressed={on} className={on ? "pill pill-active" : "pill"} onClick={() => setPolicy((p) => ({ ...p, weekOffs: on ? p.weekOffs.filter((d) => d !== day) : [...p.weekOffs, day] }))}>{name}</button>;
          })}
        </div>
      </fieldset>
      <fieldset className="grid gap-3" disabled={!canEdit}>
        <legend className="text-sm font-semibold">Leave allowance per year (days)</legend>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {Object.keys(LEAVE_NAMES).map((type) => <label key={type} className={label}>{LEAVE_NAMES[type]}<input type="number" min={0} max={366} step="0.5" className={field} value={policy.leaveAllowance[type] ?? 0} onChange={(e) => setPolicy((p) => ({ ...p, leaveAllowance: { ...p.leaveAllowance, [type]: number(e.target.value) } }))} /></label>)}
          <label className={label}>Leave year starts<select className={field} value={policy.leaveYearStartMonth} onChange={(e) => setPolicy((p) => ({ ...p, leaveYearStartMonth: number(e.target.value) }))}>{["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].map((name, i) => <option key={name} value={i + 1}>{name}</option>)}</select></label>
        </div>
        <p className="text-xs text-muted-foreground">A type set to 0 is not limited. Unpaid leave is never limited and is always loss of pay.</p>
      </fieldset>
      <fieldset className="grid gap-3" disabled={!canEdit}>
        <legend className="text-sm font-semibold">Late arrival rule for payroll</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={label}>Every this many late arrivals in a month (0 = no deduction)<input type="number" min={0} max={31} className={field} value={policy.lateRule.every} onChange={(e) => setPolicy((p) => ({ ...p, lateRule: { ...p.lateRule, every: Math.round(number(e.target.value)) } }))} /></label>
          <label className={label}>Deduct this many days of pay<input type="number" min={0} max={5} step="0.25" className={field} value={policy.lateRule.deductDays} onChange={(e) => setPolicy((p) => ({ ...p, lateRule: { ...p.lateRule, deductDays: number(e.target.value) } }))} /></label>
        </div>
      </fieldset>
      {canEdit ? <div><Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save policy"}</Button></div> : <p className="text-xs text-muted-foreground">Only the HR Head or Super Admin can change this.</p>}
    </form>
  );
}

/** Shift timings, weekly off, leave allowances and the late rule that attendance, leave balances and payroll all follow. */
export function HrPolicyCard() {
  const policy = useQuery({ queryKey: ["hr-policy"], queryFn: hrApi.policy });
  return (
    <section className="panel grid gap-4 p-6" aria-label="Shift and leave policy">
      <div><h3 className="font-semibold">Shift & leave policy</h3><p className="text-sm text-muted-foreground">One company policy for attendance, leave balances and payroll.</p></div>
      {policy.isError && <p role="alert" className="text-sm text-destructive">{policy.error.message}</p>}
      {policy.isPending && <p className="loading-state text-sm text-muted-foreground">Loading policy…</p>}
      {policy.data && <PolicyForm key={JSON.stringify(policy.data.policy)} saved={policy.data.policy} canEdit={policy.data.canEdit} />}
    </section>
  );
}
