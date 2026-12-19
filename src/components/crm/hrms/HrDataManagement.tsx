import {Bin} from "../social/Studio";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { HR_ADMIN_KINDS, hrAdminApi, type HrAdminKind, type HrAdminResult } from "@/lib/crm/hr-admin";

const WORD = "DELETE";

/** Super Admin only: pick wrong, demo or test HR records and remove them. Employees, departments, designations, salary
 * structures and policy are never removed here; a record that closed payroll or an approved leave depends on is held back. */
export function HrDataManagement({ period }: { period: string }) {
  const qc = useQueryClient();
  const [kind, setKind] = useState<HrAdminKind>("attendance");
  const [everyMonth, setEveryMonth] = useState(false);
  const [find, setFind] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<HrAdminResult | null>(null);
  // Attendance is always read one month at a time.
  const month = everyMonth && kind !== "attendance" ? "" : period.slice(0, 7);
  const data = useQuery({ queryKey: ["hr-admin", kind, month], queryFn: () => hrAdminApi.data(kind, month) });
  const rows = data.data?.records ?? [];
  const shown = rows.filter((row) => !find || `${row.title} ${row.detail}`.toLowerCase().includes(find.toLowerCase()));
  const free = shown.filter((row) => !row.block).map((row) => row.id);
  const chosen = picked.filter((id) => free.includes(id));
  const remove = useMutation({
    mutationFn: () => hrAdminApi.remove(kind, chosen),
    onSuccess: async (done) => {
      await qc.invalidateQueries({queryKey:["studio","bin"]});
      setResult(done); setPicked([]); setAsking(false); setTyped("");
      // Every HR list is read again, so attendance, leave, payroll and documents show the removal at once.
      await qc.invalidateQueries();
      toast.success(`${done.deleted.length} removed${done.refused.length ? `, ${done.refused.length} kept` : ""}`);
    },
    onError: (error) => toast.error(error.message),
  });
  const pick = (next: HrAdminKind) => { setKind(next); setPicked([]); setResult(null); setFind(""); };
  const kindName = HR_ADMIN_KINDS.find(([key]) => key === kind)?.[1] ?? "";
  return (
    <section className="grid gap-4" aria-label="HR data management">
      <Bin hr/>
      <div className="panel grid grid-cols-[auto_minmax(0,1fr)] gap-3 p-4">
        <ShieldAlert className="size-5 text-destructive" aria-hidden />
        <div className="grid gap-1 text-sm">
          <p className="font-semibold">Remove wrong, demo or test HR records</p>
          <p className="text-muted-foreground">Bulk-removed reviews, documents and offers are recoverable for 30 days. Other removals are permanent. All removals are logged. Employees, departments, designations, salary structures and policy are never removed here. A month closed by a finalised or paid salary slip keeps its attendance, leave and holidays until that slip is reopened as a draft.</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Kind of HR record">
        {HR_ADMIN_KINDS.map(([key, title]) => <button type="button" key={key} aria-pressed={kind === key} className={kind === key ? "pill pill-active" : "pill"} onClick={() => pick(key)}>{title}</button>)}
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <label className="grid gap-1 text-sm font-medium">Find<Input type="search" value={find} placeholder="Employee, date or status" onChange={(e) => setFind(e.target.value)} /></label>
        {kind !== "attendance" && <label className="inline-flex items-center gap-2 pb-2 text-sm font-medium"><Checkbox checked={everyMonth} onCheckedChange={(on) => { setEveryMonth(on === true); setPicked([]); }} />Show every month</label>}
      </div>
      <p className="text-xs text-muted-foreground">{month ? `Showing ${month} (the period chosen above).` : "Showing every month, newest first."}</p>
      {data.isError && <p role="alert" className="text-sm text-destructive">{data.error.message}</p>}
      {data.isPending && <p className="loading-state text-sm text-muted-foreground">Loading records…</p>}
      {data.isSuccess && shown.length === 0 && <p className="empty-state text-sm text-muted-foreground">Nothing to show here.</p>}
      {shown.length > 0 && (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <label className="inline-flex min-w-0 items-center gap-2 text-sm font-medium">
              <Checkbox checked={free.length > 0 && chosen.length === free.length} onCheckedChange={(on) => setPicked(on === true ? free : [])} aria-label="Select all shown" />
              <span className="truncate">Select all shown ({free.length})</span>
            </label>
            <Button type="button" variant="destructive" disabled={chosen.length === 0} onClick={() => { setTyped(""); setAsking(true); }}><Trash2 className="size-4" />Delete selected ({chosen.length})</Button>
          </div>
          <ul className="grid gap-2">
            {shown.map((row) => (
              <li key={row.id} className="panel grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 p-3">
                <Checkbox className="mt-1" disabled={Boolean(row.block)} checked={chosen.includes(row.id)} aria-label={`Select ${row.title}`} onCheckedChange={(on) => setPicked((list) => (on === true ? [...new Set([...list, row.id])] : list.filter((id) => id !== row.id)))} />
                <div className="min-w-0 text-sm">
                  <p className="truncate font-medium">{row.title}</p>
                  <p className="truncate text-muted-foreground">{row.detail}</p>
                  {row.blockText && <p className="mt-1 text-xs font-medium text-destructive">Cannot be removed yet: {row.blockText}</p>}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {result && (
        <div className="panel grid gap-2 p-4 text-sm" role="status">
          <p className="font-semibold">{result.deleted.length} removed · {result.refused.length} kept</p>
          {result.refused.map((r) => <p key={r.id} className="text-muted-foreground">{r.title || "Record"}: {r.text ?? "Could not be removed."}</p>)}
        </div>
      )}
      <AlertDialog open={asking} onOpenChange={(open) => { if (!remove.isPending) setAsking(open); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {chosen.length} {kindName.toLowerCase()} record{chosen.length === 1 ? "" : "s"}?</AlertDialogTitle>
            <AlertDialogDescription>This cannot be undone. Each removal is written to the audit log with your name.</AlertDialogDescription>
          </AlertDialogHeader>
          <label className="grid gap-1 text-sm font-medium">Type {WORD} to confirm<Input value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} /></label>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Keep</AlertDialogCancel>
            <Button type="button" variant="destructive" disabled={typed.trim() !== WORD || remove.isPending} onClick={() => remove.mutate()}>{remove.isPending ? "Deleting…" : "Confirm removal"}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
