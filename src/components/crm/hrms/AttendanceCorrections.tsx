import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hrApi } from "@/lib/crm/hr-payroll";
import { attendanceLabel } from "@/lib/crm/hrms";
import { ATTENDANCE_STATUS_VALUES } from "@/lib/crm/row-shapes";
import { oneOf } from "@/lib/checked";
import { field, nameOf, useEmployees } from "./shared";

const label = "grid gap-1 text-sm font-medium";

/** Attendance correction requests. An employee asks for one of their own days to be corrected; HR or their reporting
 * line approves or rejects it, and only an approval changes the attendance sheet. */
export function AttendanceCorrections({ meId, manage }: { meId: string; manage: boolean }) {
  const qc = useQueryClient(), employees = useEmployees();
  const [date, setDate] = useState("");
  const [status, setStatus] = useState<string>("present");
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [reason, setReason] = useState("");
  const list = useQuery({ queryKey: ["attendance", "corrections"], queryFn: hrApi.corrections });
  const refresh = () => qc.invalidateQueries({ queryKey: ["attendance"] });
  const ask = useMutation({
    mutationFn: () => hrApi.requestCorrection({ work_date: date, status, check_in: checkIn || null, check_out: checkOut || null, reason }),
    onSuccess: async () => { setDate(""); setReason(""); setCheckIn(""); setCheckOut(""); await refresh(); toast.success("Correction request sent"); },
    onError: (error) => toast.error(error.message),
  });
  const decide = useMutation({
    mutationFn: (data: { id: string; status: "approved" | "rejected" }) => hrApi.decideCorrection({ ...data, note: null }),
    onSuccess: async (_done, sent) => { await refresh(); toast.success(sent.status === "approved" ? "Attendance corrected" : "Request rejected"); },
    onError: (error) => toast.error(error.message),
  });
  const rows = list.data ?? [];
  const mine = rows.filter((r) => r.user_id === meId), team = rows.filter((r) => r.user_id !== meId);
  const row = (r: (typeof rows)[number], decidable: boolean) => (
    <li key={r.id} className="panel grid gap-2 p-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="min-w-0">
        <p className="truncate font-medium">{decidable ? `${nameOf(employees.data, r.user_id)} · ` : ""}{r.work_date} → {attendanceLabel(oneOf(ATTENDANCE_STATUS_VALUES, r.requested_status, "present"))}{r.requested_check_in ? ` · ${r.requested_check_in} → ${r.requested_check_out ?? "—"}` : ""}</p>
        <p className="truncate text-muted-foreground">{r.reason}</p>
      </div>
      {decidable && r.status === "pending" ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, status: "approved" })}>Approve</Button>
          <Button type="button" size="sm" variant="outline" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, status: "rejected" })}>Reject</Button>
        </div>
      ) : <span className={`text-xs font-semibold ${r.status === "approved" ? "text-success" : r.status === "rejected" ? "text-destructive" : "text-muted-foreground"}`}>{r.status === "pending" ? "Waiting for approval" : r.status === "approved" ? "Approved" : "Rejected"}</span>}
    </li>
  );
  return (
    <section className="grid gap-4" aria-label="Attendance corrections">
      <div>
        <h3 className="font-semibold">Attendance corrections</h3>
        <p className="text-sm text-muted-foreground">Missed a punch or marked wrongly? Ask for the day to be corrected. Nothing changes until it is approved.</p>
      </div>
      <form className="panel grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto] lg:items-end" onSubmit={(e) => { e.preventDefault(); ask.mutate(); }}>
        <label className={label}>Day<input type="date" className={field} required value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className={label}>Should be<select className={field} value={status} onChange={(e) => setStatus(e.target.value)}>{ATTENDANCE_STATUS_VALUES.map((v) => <option key={v} value={v}>{attendanceLabel(v)}</option>)}</select></label>
        <label className={label}>Check in<input type="time" className={field} value={checkIn} onChange={(e) => setCheckIn(e.target.value)} /></label>
        <label className={label}>Check out<input type="time" className={field} value={checkOut} onChange={(e) => setCheckOut(e.target.value)} /></label>
        <label className={`${label} sm:col-span-2 lg:col-span-4`}>Reason<Input required minLength={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <Button type="submit" disabled={ask.isPending || !date || reason.trim().length < 3}>Ask for correction</Button>
      </form>
      {list.isError && <p role="alert" className="text-sm text-destructive">{list.error.message}</p>}
      {mine.length > 0 && <ul className="grid gap-2" aria-label="My requests">{mine.map((r) => row(r, false))}</ul>}
      {manage && (
        <div className="grid gap-2">
          <h4 className="text-sm font-semibold">Team requests</h4>
          {team.length > 0 ? <ul className="grid gap-2">{team.map((r) => row(r, true))}</ul> : <p className="empty-state text-sm text-muted-foreground">No correction request from the team.</p>}
        </div>
      )}
    </section>
  );
}
