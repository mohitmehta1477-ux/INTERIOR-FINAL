import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Download, LogIn, LogOut, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db } from "@/lib/crm/db";
import { downloadCsv } from "@/lib/export-csv";
import {
  ATTENDANCE_STATUSES,
  attendanceLabel,
  monthLabel,
  type AttendanceStatus,
} from "@/lib/crm/hrms";
import { field, card, useEmployees, nameOf } from "./shared";
import { todayIso, useToday } from "@/hooks/use-today";
import { oneOf } from "@/lib/checked";
import { ATTENDANCE_STATUS_VALUES } from "@/lib/crm/row-shapes";

/* ---------------- Attendance ---------------- */
export function AttendanceTab({
  manage,
  period,
  meId,
}: {
  manage: boolean;
  period: string;
  meId?: string;
}) {
  const qc = useQueryClient();
  const employees = useEmployees();
  const rows = useQuery({
    queryKey: ["attendance", period],
    queryFn: () => db.listAttendance(period),
  });
  const [userId, setUserId] = useState("");
  const [date, setDate] = useState(todayIso);
  const [status, setStatus] = useState<AttendanceStatus>("present");
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");

  const refresh = () => qc.invalidateQueries({ queryKey: ["attendance"] });

  const save = useMutation({
    mutationFn: () =>
      db.markAttendance({
        user_id: userId,
        work_date: date,
        status,
        check_in: checkIn || null,
        check_out: checkOut || null,
        notes: null,
      }),
    onSuccess: () => {
      toast.success("Attendance saved");
      void refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: (id: string) => db.deleteAttendance(id),
    onSuccess: refresh,
    onError: (e: Error) => toast.error(e.message),
  });

  const punchIn = useMutation({
    mutationFn: () => db.punchIn(),
    onSuccess: () => {
      toast.success("Checked in");
      void refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const punchOut = useMutation({
    mutationFn: () => db.punchOut(),
    onSuccess: () => {
      toast.success("Checked out");
      void refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const approveMonth = useMutation({
    mutationFn: (id: string) => db.approveAttendanceMonth(id, period),
    onSuccess: (count) => {
      toast.success(count ? `${count} day(s) approved` : "Nothing left to approve");
      void refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const approveAll = useMutation({
    mutationFn: async (ids: string[]) => {
      let total = 0;
      for (const id of ids) total += await db.approveAttendanceMonth(id, period);
      return total;
    },
    onSuccess: (count) => {
      toast.success(count ? `${count} day(s) approved` : "Nothing left to approve");
      void refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const all = rows.data ?? [];
  const today = useToday();
  const myToday = meId ? all.find((r) => r.user_id === meId && r.work_date === today) : undefined;

  // Per-employee month summary for the approval panel.
  const byUser = new Map<string, { present: number; pending: number; approved: number }>();
  for (const r of all) {
    const s = byUser.get(r.user_id) ?? { present: 0, pending: 0, approved: 0 };
    if (r.status === "present" || r.status === "half_day") s.present += 1;
    if (r.approved_at) s.approved += 1;
    else s.pending += 1;
    byUser.set(r.user_id, s);
  }
  const summary = [...byUser.entries()];
  const pendingIds = summary.filter(([, s]) => s.pending > 0).map(([id]) => id);

  return (
    <>
      {!manage ? (
        <section className={card}>
          <h2 className="text-section">Today — {today}</h2>
          <p className="text-muted-foreground mt-1 text-sm">
            {myToday?.check_in
              ? `Checked in at ${myToday.check_in}${myToday.check_out ? `, checked out at ${myToday.check_out}` : ""}.`
              : "You have not checked in yet today."}
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button
              disabled={!!myToday?.check_in || punchIn.isPending}
              onClick={() => punchIn.mutate()}
            >
              <LogIn className="size-4" /> Check in
            </Button>
            <Button
              variant="outline"
              disabled={!myToday?.check_in || !!myToday?.check_out || punchOut.isPending}
              onClick={() => punchOut.mutate()}
            >
              <LogOut className="size-4" /> Check out
            </Button>
          </div>
        </section>
      ) : null}

      {manage ? (
        <section className={card}>
          <h2 className="text-section">Mark attendance</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <Label className="text-xs">Employee</Label>
              <select
                className={field}
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
              >
                <option value="">Select…</option>
                {(employees.data ?? []).map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.full_name || e.email}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label className="text-xs">Date</Label>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div>
              <Label className="text-xs">Status</Label>
              <select
                className={field}
                value={status}
                onChange={(e) => setStatus(oneOf(ATTENDANCE_STATUS_VALUES, e.target.value, status))}
              >
                {ATTENDANCE_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label className="text-xs">Check in</Label>
              <Input
                type="time"
                value={checkIn}
                onChange={(e) => setCheckIn(e.target.value)}
              />
            </div>
            <div>
              <Label className="text-xs">Check out</Label>
              <Input
                type="time"
                value={checkOut}
                onChange={(e) => setCheckOut(e.target.value)}
              />
            </div>
          </div>
          <Button
            className="mt-4"
            disabled={!userId || save.isPending}
            onClick={() => save.mutate()}
          >
            Save attendance
          </Button>
        </section>
      ) : null}

      {manage ? (
        <section className={card}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-section">Monthly approval — {monthLabel(period)}</h2>
              <p className="text-muted-foreground mt-1 text-sm">
                Approve a full month in one click. Approved days feed the salary slips.
              </p>
            </div>
            <Button
              disabled={pendingIds.length === 0 || approveAll.isPending}
              onClick={() => approveAll.mutate(pendingIds)}
            >
              <CheckCircle2 className="size-4" /> Approve all ({pendingIds.length})
            </Button>
          </div>
          <div className="mt-4 space-y-2">
            {summary.map(([id, s]) => (
              <div
                key={id}
                className="hairline bg-secondary/25 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-sm"
              >
                <span className="font-medium">{nameOf(employees.data, id)}</span>
                <span className="text-muted-foreground text-xs">
                  {s.present} working day(s) · {s.approved} approved · {s.pending} pending
                </span>
                <Button
                  size="sm"
                  variant={s.pending ? "default" : "outline"}
                  disabled={s.pending === 0 || approveMonth.isPending}
                  onClick={() => approveMonth.mutate(id)}
                >
                  {s.pending ? "Approve month" : "Approved"}
                </Button>
              </div>
            ))}
            {summary.length === 0 ? (
              <p className="text-muted-foreground text-sm">Nothing marked this month.</p>
            ) : null}
          </div>
        </section>
      ) : null}

      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-section">{monthLabel(period)} register</h2>
          <Button
            variant="outline"
            size="sm"
            disabled={all.length === 0}
            onClick={() =>
              downloadCsv(`attendance-${period.slice(0, 7)}`, all, [
                { header: "Employee", value: (r) => nameOf(employees.data, r.user_id) },
                { header: "Date", value: (r) => r.work_date },
                { header: "Status", value: (r) => attendanceLabel(r.status) },
                { header: "Check in", value: (r) => r.check_in ?? "" },
                { header: "Check out", value: (r) => r.check_out ?? "" },
                { header: "Approved", value: (r) => (r.approved_at ? "Yes" : "No") },
              ])
            }
          >
            <Download className="size-4" /> Export CSV
          </Button>
        </div>
        <div className="mt-4 space-y-2">
          {all.map((r) => (
            <div
              key={r.id}
              className="hairline bg-secondary/25 hover:bg-secondary/55 transition-colors flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-sm"
            >
              <span className="font-medium">{nameOf(employees.data, r.user_id)}</span>
              <span className="text-muted-foreground">{r.work_date}</span>
              <span>{attendanceLabel(r.status)}{r.late ? <span className="ml-2 rounded-full bg-warning/20 px-2 py-0.5 text-xs font-semibold text-warning-foreground">Late</span> : null}</span>
              <span className="text-muted-foreground text-xs">
                {r.check_in ?? "—"} → {r.check_out ?? "—"}
              </span>
              <span className="text-xs">
                {r.approved_at ? (
                  <span className="text-primary inline-flex items-center gap-1">
                    <CheckCircle2 className="size-3.5" /> Approved
                  </span>
                ) : (
                  <span className="text-muted-foreground">Pending</span>
                )}
              </span>
              {manage ? (
                <Button variant="ghost" size="sm" onClick={() => remove.mutate(r.id)}>
                  <Trash2 className="size-4" />
                </Button>
              ) : null}
            </div>
          ))}
          {all.length === 0 ? (
            <p className="text-muted-foreground text-sm">No attendance marked this month.</p>
          ) : null}
        </div>
      </section>
    </>
  );
}
