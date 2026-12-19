import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { hrApi, rupees, type EmployeePay, type SalaryStructure, type Shift, type StructureRow } from "@/lib/crm/hr-payroll";
import type { Employee } from "@/lib/crm/types";
import { ConfirmDelete } from "../social/ConfirmDelete";
import { field } from "./shared";

const label = "grid gap-1 text-sm font-medium";
const EARNING_KINDS = [["percent", "% of gross"], ["fixed", "Fixed ₹ a month"]] as const;
const DEDUCTION_KINDS = [["percent_basic", "% of BASIC"], ["percent_gross", "% of gross"], ["fixed", "Fixed ₹ a month"]] as const;
const blank = { name: "", earnings: [{ label: "BASIC", kind: "percent", value: 50 }, { label: "HRA", kind: "percent", value: 20 }], deductions: [{ label: "PROVIDENT FUND", kind: "percent_basic", value: 12 }] };
const onError = (error: Error) => toast.error(error.message);

function Rows({ title, rows, kinds, onChange }: { title: string; rows: StructureRow[]; kinds: readonly (readonly [string, string])[]; onChange: (rows: StructureRow[]) => void }) {
  const set = (index: number, changes: Partial<StructureRow>) => onChange(rows.map((row, i) => (i === index ? { ...row, ...changes } : row)));
  return (
    <fieldset className="grid gap-2">
      <legend className="text-sm font-semibold">{title}</legend>
      {rows.map((row, index) => (
        <div key={index} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,0.7fr)_auto]">
          <input aria-label={`${title} name ${index + 1}`} className={field} required maxLength={80} value={row.label} onChange={(e) => set(index, { label: e.target.value })} />
          <Button type="button" variant="outline" size="icon" className="sm:order-last" aria-label={`Remove ${row.label}`} onClick={() => onChange(rows.filter((_, i) => i !== index))}><Trash2 className="size-4" /></Button>
          <select aria-label={`${title} type ${index + 1}`} className={field} value={row.kind} onChange={(e) => set(index, { kind: e.target.value })}>{kinds.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select>
          <input aria-label={`${title} value ${index + 1}`} type="number" min={0} step="0.01" className={field} value={row.value} onChange={(e) => set(index, { value: Number(e.target.value) || 0 })} />
        </div>
      ))}
      <div><Button type="button" variant="outline" size="sm" onClick={() => onChange([...rows, { label: "", kind: kinds[0]?.[0] ?? "fixed", value: 0 }])}><Plus className="size-4" />Add row</Button></div>
    </fieldset>
  );
}

/** Reusable salary structures: named sets of earnings and deductions that payroll applies to an employee's monthly gross. */
export function SalaryStructures({ structures, canDelete }: { structures: SalaryStructure[]; canDelete: boolean }) {
  const qc = useQueryClient();
  const [form, setForm] = useState<{ id?: string; name: string; earnings: StructureRow[]; deductions: StructureRow[] }>(blank);
  const refresh = () => qc.invalidateQueries({ queryKey: ["payroll"] });
  const save = useMutation({ mutationFn: () => hrApi.saveStructure(form), onSuccess: async () => { setForm(blank); await refresh(); toast.success("Salary structure saved"); }, onError });
  const remove = useMutation({ mutationFn: hrApi.deleteStructure, onSuccess: async () => { await refresh(); toast.success("Salary structure deleted"); }, onError });
  const share = form.earnings.filter((row) => row.kind === "percent").reduce((sum, row) => sum + row.value, 0);
  return (
    <section className="panel grid gap-4 p-6" aria-label="Salary structures">
      <div><h3 className="font-semibold">Salary structures</h3><p className="text-sm text-muted-foreground">Set one up once and reuse it for every employee on the same pay pattern. What the listed earnings leave of the gross is paid as Special Allowance.</p></div>
      {structures.length > 0 && (
        <ul className="grid gap-2">
          {structures.map((s) => (
            <li key={s.id} className="grid gap-2 rounded-lg border p-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <div className="min-w-0"><p className="truncate font-medium">{s.name} <span className="font-normal text-muted-foreground">· {s.employees ?? 0} employee{s.employees === 1 ? "" : "s"}</span></p><p className="truncate text-muted-foreground">{[...s.earnings, ...s.deductions].map((row) => `${row.label} ${row.kind === "fixed" ? rupees(row.value) : `${row.value}%`}`).join(" · ")}</p></div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setForm({ id: s.id, name: s.name, earnings: s.earnings, deductions: s.deductions })}>Edit</Button>
                {canDelete && <ConfirmDelete label={`Delete ${s.name}`} question="Delete this structure?" busy={remove.isPending} onConfirm={() => remove.mutate(s.id)} />}
              </div>
            </li>
          ))}
        </ul>
      )}
      <form className="grid gap-4 rounded-lg border border-dashed p-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <label className={label}>{form.id ? "Structure name (editing)" : "New structure name"}<input className={field} required minLength={2} maxLength={120} value={form.name} placeholder="e.g. Standard staff" onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} /></label>
        <div className="grid gap-4 lg:grid-cols-2">
          <Rows title="Earnings" rows={form.earnings} kinds={EARNING_KINDS} onChange={(earnings) => setForm((f) => ({ ...f, earnings }))} />
          <Rows title="Deductions" rows={form.deductions} kinds={DEDUCTION_KINDS} onChange={(deductions) => setForm((f) => ({ ...f, deductions }))} />
        </div>
        {share > 100 && <p role="alert" className="text-sm text-destructive">The earnings add up to {share}% of gross. Keep them at 100% or less.</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={save.isPending || share > 100 || form.earnings.length === 0}>{form.id ? "Save changes" : "Add structure"}</Button>
          {form.id && <Button type="button" variant="outline" onClick={() => setForm(blank)}>Cancel</Button>}
        </div>
      </form>
    </section>
  );
}

function PayRow({ employee, saved, structures, shifts }: { employee: Employee; saved: EmployeePay | undefined; structures: SalaryStructure[]; shifts: Shift[] }) {
  const qc = useQueryClient();
  const [structure, setStructure] = useState(saved?.structure_id ?? "");
  const [gross, setGross] = useState(String(saved?.monthly_gross ?? ""));
  const [shift, setShift] = useState(saved?.shift_id ?? "");
  const changed = structure !== (saved?.structure_id ?? "") || Number(gross || 0) !== (saved?.monthly_gross ?? 0) || shift !== (saved?.shift_id ?? "");
  const save = useMutation({ mutationFn: () => hrApi.savePay({ user_id: employee.id, structure_id: structure || null, monthly_gross: Number(gross || 0), shift_id: shift || null }), onSuccess: async () => { await qc.invalidateQueries({ queryKey: ["payroll"] }); await qc.invalidateQueries({ queryKey: ["attendance"] }); toast.success(`Pay set-up saved for ${employee.full_name || employee.email}`); }, onError });
  return (
    <li className="grid gap-2 rounded-lg border p-3 lg:grid-cols-[minmax(0,1.2fr)_repeat(3,minmax(0,1fr))_auto] lg:items-end">
      <div className="min-w-0 text-sm"><p className="truncate font-medium">{employee.full_name || employee.email}</p><p className="truncate text-muted-foreground">{employee.employee_code || "No employee ID"} · {employee.designation || "No designation"}</p></div>
      <label className={label}>Salary structure<select className={field} value={structure} onChange={(e) => setStructure(e.target.value)}><option value="">Not set</option>{structures.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label className={label}>Monthly gross (₹)<input type="number" min={0} step="0.01" className={field} value={gross} onChange={(e) => setGross(e.target.value)} /></label>
      <label className={label}>Shift<select className={field} value={shift} onChange={(e) => setShift(e.target.value)}><option value="">{shifts[0] ? `${shifts[0].name} (default)` : "Default"}</option>{shifts.map((s) => <option key={s.id} value={s.id}>{s.name} · {s.start}–{s.end}</option>)}</select></label>
      <Button type="button" variant="outline" disabled={!changed || save.isPending} onClick={() => save.mutate()}>Save</Button>
    </li>
  );
}

/** Each employee's salary structure, monthly gross and shift. HR only. */
export function PaySetup({ employees, structures, shifts }: { employees: Employee[]; structures: SalaryStructure[]; shifts: Shift[] }) {
  const pay = useQuery({ queryKey: ["payroll", "pay"], queryFn: hrApi.pay });
  const staff = employees.filter((e) => e.is_active && !e.roles.every((role) => role === "customer" || role === "vendor"));
  return (
    <section className="panel grid gap-4 p-6" aria-label="Pay set-up">
      <div><h3 className="font-semibold">Pay set-up</h3><p className="text-sm text-muted-foreground">Confidential: only HR and the Super Admin see this.</p></div>
      {pay.isError && <p role="alert" className="text-sm text-destructive">{pay.error.message}</p>}
      {pay.isPending && <p className="loading-state text-sm text-muted-foreground">Loading pay set-up…</p>}
      {pay.data && <ul className="grid gap-2">{staff.map((e) => { const saved = pay.data.find((p) => p.user_id === e.id); return <PayRow key={`${e.id}:${saved?.structure_id ?? ""}:${saved?.monthly_gross ?? 0}:${saved?.shift_id ?? ""}`} employee={e} saved={saved} structures={structures} shifts={shifts} />; })}</ul>}
    </section>
  );
}
