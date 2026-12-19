import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { hrApi, rupees, type PayrollRow } from "@/lib/crm/hr-payroll";
import { monthLabel } from "@/lib/crm/hrms";
import { PaySetup, SalaryStructures } from "./PaySetup";
import { useEmployees } from "./shared";

const SLIP_TEXT: Record<string, string> = { draft: "Draft — waiting for review", finalised: "Finalised", paid: "Paid" };
const dayParts = (row: PayrollRow) => [["Present", row.days.present + row.days.workFromHome], ["Half days", row.days.halfDays], ["Paid leave", row.days.paidLeave], ["Holidays", row.days.holidays], ["Week-offs", row.days.weekOffs], ["Loss of pay", row.days.lossOfPayDays], ["Late", row.days.lates]] as const;

/** Payroll for one month, worked out from approved attendance, approved leave, holidays and the company policy.
 * HR creates draft slips; the HR Head or Super Admin reviews and finalises them. */
export function PayrollTab({ period }: { period: string }) {
  const qc = useQueryClient(), employees = useEmployees();
  const [picked, setPicked] = useState<string[]>([]);
  const [asking, setAsking] = useState(false);
  const [skipped, setSkipped] = useState<{ userId: string; name: string; reason: string }[]>([]);
  const preview = useQuery({ queryKey: ["payroll", "preview", period], queryFn: () => hrApi.preview(period) });
  const structures = useQuery({ queryKey: ["payroll", "structures"], queryFn: hrApi.structures });
  const refresh = async () => { await qc.invalidateQueries({ queryKey: ["payroll"] }); await qc.invalidateQueries({ queryKey: ["salary"] }); };
  const rows = preview.data?.rows ?? [];
  const ready = rows.filter((row) => row.pay && (!row.slip || row.slip.status === "draft")).map((row) => row.userId);
  const chosen = picked.filter((id) => ready.includes(id));
  const drafts = rows.filter((row) => row.slip?.status === "draft").map((row) => row.slip?.id ?? "").filter(Boolean);
  const run = useMutation({ mutationFn: () => hrApi.run(period, chosen), onSuccess: async (done) => { setPicked([]); setSkipped(done.skipped); await refresh(); toast.success(`${done.saved.length} draft slip${done.saved.length === 1 ? "" : "s"} saved`); }, onError: (error) => toast.error(error.message) });
  const finalise = useMutation({ mutationFn: () => hrApi.finalise(drafts), onSuccess: async (done) => { setAsking(false); await refresh(); toast.success(`${done.finalised} slip${done.finalised === 1 ? "" : "s"} finalised`); }, onError: (error) => { setAsking(false); toast.error(error.message); } });
  if (structures.data && !structures.data.ready) return <p className="empty-state text-sm text-muted-foreground">Payroll needs the latest database tables. Ask the Super Admin to import all-additive-tables.sql.</p>;
  return (
    <div className="grid gap-6">
      <section className="panel grid gap-4 p-6" aria-label="Payroll">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <div><h3 className="font-semibold">Payroll — {monthLabel(period)}</h3><p className="text-sm text-muted-foreground">Only approved attendance counts. A working day with no approved attendance or approved leave is loss of pay.</p></div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={chosen.length === 0 || run.isPending} onClick={() => run.mutate()}>{run.isPending ? "Saving…" : `Create draft slips (${chosen.length})`}</Button>
            {preview.data?.canFinalise && <Button type="button" variant="outline" disabled={drafts.length === 0 || finalise.isPending} onClick={() => setAsking(true)}>Review & finalise ({drafts.length})</Button>}
          </div>
        </div>
        {preview.isError && <p role="alert" className="text-sm text-destructive">{preview.error.message}</p>}
        {preview.isPending && <p className="loading-state text-sm text-muted-foreground">Working out the month…</p>}
        {preview.data && !preview.data.canFinalise && drafts.length > 0 && <p className="text-sm text-muted-foreground">{drafts.length} draft slip{drafts.length === 1 ? " is" : "s are"} waiting for the HR Head's review.</p>}
        {rows.length > 0 && (
          <label className="inline-flex items-center gap-2 text-sm font-medium"><Checkbox checked={ready.length > 0 && chosen.length === ready.length} onCheckedChange={(on) => setPicked(on === true ? ready : [])} aria-label="Select everyone ready" />Select everyone ready ({ready.length})</label>
        )}
        <ul className="grid gap-2">
          {rows.map((row) => (
            <li key={row.userId} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-lg border p-3">
              <Checkbox className="mt-1" disabled={!ready.includes(row.userId)} checked={chosen.includes(row.userId)} aria-label={`Select ${row.name}`} onCheckedChange={(on) => setPicked((list) => (on === true ? [...new Set([...list, row.userId])] : list.filter((id) => id !== row.userId)))} />
              <div className="grid min-w-0 gap-2 text-sm">
                <div className="grid gap-1 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-baseline">
                  <p className="truncate font-medium">{row.name} <span className="font-normal text-muted-foreground">· {row.employeeCode || "No ID"} · {row.structureName ?? "No salary structure"}</span></p>
                  <p className="font-semibold">{row.pay ? `Net ${rupees(row.pay.net)}` : "Set up pay first"}</p>
                </div>
                <dl className="grid grid-cols-3 gap-2 sm:grid-cols-7">
                  {dayParts(row).map(([title, value]) => <div key={title} className="rounded-md bg-muted px-2 py-1"><dt className="truncate text-xs text-muted-foreground">{title}</dt><dd className="font-semibold">{value}</dd></div>)}
                </dl>
                <p className="text-xs text-muted-foreground">
                  Paid {row.days.paidDays} of {row.days.daysInMonth} days{row.days.lateDeduction > 0 ? ` (${row.days.lateDeduction} deducted for late arrivals)` : ""}{row.pay ? ` · earned ${rupees(row.pay.gross)} of ${rupees(row.monthlyGross)} · deductions ${rupees(row.pay.deductions)}` : ""}
                  {row.slip ? ` · ${SLIP_TEXT[row.slip.status] ?? row.slip.status}` : ""}
                </p>
                {row.unapprovedDays > 0 && <p className="text-xs font-medium text-destructive">{row.unapprovedDays} attendance day{row.unapprovedDays === 1 ? " is" : "s are"} not approved yet and not paid. Approve the month in Attendance & Leaves first.</p>}
              </div>
            </li>
          ))}
        </ul>
        {skipped.length > 0 && <div className="rounded-lg border border-dashed p-3 text-sm" role="status"><p className="font-semibold">Not saved</p>{skipped.map((s) => <p key={s.userId} className="text-muted-foreground">{s.name}: {s.reason}</p>)}</div>}
      </section>
      <SalaryStructures structures={structures.data?.structures ?? []} canDelete={preview.data?.canFinalise ?? false} />
      <PaySetup employees={employees.data ?? []} structures={structures.data?.structures ?? []} shifts={preview.data?.policy.shifts ?? []} />
      <AlertDialog open={asking} onOpenChange={(open) => { if (!finalise.isPending) setAsking(open); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Finalise {drafts.length} salary slip{drafts.length === 1 ? "" : "s"} for {monthLabel(period)}?</AlertDialogTitle>
            <AlertDialogDescription>Check each draft below in Salary slips first. A finalised slip is not rewritten by payroll again, and only the HR Head or Super Admin can change it.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={finalise.isPending}>Not yet</AlertDialogCancel>
            <Button type="button" disabled={finalise.isPending} onClick={() => finalise.mutate()}>{finalise.isPending ? "Finalising…" : "Reviewed — finalise"}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
