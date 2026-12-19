import { useQuery } from "@tanstack/react-query";

import { db } from "@/lib/crm/db";
import {
  ATTENDANCE_STATUSES,
  attendanceLabel,
  inr,
  leaveTypeLabel,
  monthLabel,
  netPay,
  type AttendanceStatus,
} from "@/lib/crm/hrms";
import { card, useEmployees, nameOf } from "./shared";
import { toNumber } from "@/lib/checked";

const today = () => new Date().toISOString().slice(0, 10);

function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="panel p-5">
      <p className="text-muted-foreground text-xs tracking-wide uppercase">{label}</p>
      <p className="mt-2 text-2xl font-semibold">{value}</p>
      {hint ? <p className="text-muted-foreground mt-1 text-xs">{hint}</p> : null}
    </div>
  );
}

function Bar({ label, value, total }: { label: string; value: number; total: number }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div>
      <div className="flex items-center justify-between text-sm">
        <span>{label}</span>
        <span className="text-muted-foreground">
          {value} · {pct}%
        </span>
      </div>
      <div className="bg-muted mt-1.5 h-2 w-full overflow-hidden rounded-full">
        <div className="bg-primary h-full rounded-full" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

const countBy = (rows: { status: AttendanceStatus }[], s: AttendanceStatus) =>
  rows.filter((r) => r.status === s).length;

export function OverviewTab({ period }: { period: string }) {
  const employees = useEmployees();
  const departments = useQuery({
    queryKey: ["departments"],
    queryFn: () => db.listDepartments(),
  });
  const attendance = useQuery({
    queryKey: ["attendance", period],
    queryFn: () => db.listAttendance(period),
  });
  const leaves = useQuery({ queryKey: ["leaves"], queryFn: () => db.listLeaves() });
  const reviews = useQuery({
    queryKey: ["reviews", period],
    queryFn: () => db.listReviews(period),
  });
  const slips = useQuery({
    queryKey: ["salary", period],
    queryFn: () => db.listSalarySlips(period),
  });
  const offers = useQuery({ queryKey: ["offers"], queryFn: () => db.listOffers() });

  const staff = employees.data ?? [];
  const onRoll = staff.filter((e) => e.is_active);
  const exited = staff.filter((e) => !e.is_active);
  const monthKey = period.slice(0, 7);
  const joiners = staff.filter((e) => (e.joined_on ?? "").slice(0, 7) === monthKey);

  const att = attendance.data ?? [];
  const day = today();
  const todays = att.filter((a) => a.work_date === day);
  const presentToday = countBy(todays, "present") + countBy(todays, "half_day");
  const workedMonth = att.filter(
    (a) => a.status !== "holiday" && a.status !== "week_off",
  );
  const presentMonth = countBy(att, "present") + countBy(att, "half_day");
  const presentRate =
    workedMonth.length > 0 ? Math.round((presentMonth / workedMonth.length) * 100) : 0;

  const allLeaves = leaves.data ?? [];
  const pendingLeaves = allLeaves.filter((l) => l.status === "pending");
  const approvedThisMonth = allLeaves.filter(
    (l) => l.status === "approved" && l.start_date.slice(0, 7) === monthKey,
  );

  const paySlips = slips.data ?? [];
  const gross = paySlips.reduce(
    (s, x) => s + toNumber(x.basic) + toNumber(x.hra) + toNumber(x.allowances),
    0,
  );
  const deductions = paySlips.reduce((s, x) => s + toNumber(x.deductions), 0);
  const net = paySlips.reduce((s, x) => s + netPay(x), 0);
  const paidOut = paySlips.filter((x) => x.status === "paid");
  const pendingPay = paySlips.filter((x) => x.status !== "paid");
  const avgCtc = paySlips.length > 0 ? net / paySlips.length : 0;

  const revs = reviews.data ?? [];
  const avgRating =
    revs.length > 0 ? revs.reduce((s, r) => s + toNumber(r.rating), 0) / revs.length : 0;

  const allOffers = offers.data ?? [];
  const openOffers = allOffers.filter((o) => o.status === "sent" || o.status === "draft");
  const acceptedOffers = allOffers.filter((o) => o.status === "accepted");

  const deptRows = (departments.data ?? []).map((d) => {
    const people = onRoll.filter((e) => e.department_id === d.id);
    const ids = new Set(people.map((p) => p.id));
    const deptSlips = paySlips.filter((s) => ids.has(s.user_id));
    return {
      id: d.id,
      name: d.name,
      head: nameOf(staff, d.head_id),
      count: people.length,
      payroll: deptSlips.reduce((s, x) => s + netPay(x), 0),
    };
  });
  const unassigned = onRoll.filter((e) => !e.department_id).length;

  const loading =
    employees.isLoading || attendance.isLoading || slips.isLoading || leaves.isLoading;

  return (
    <div className="space-y-6">
      {loading ? <p className="loading-state text-muted-foreground text-sm">Loading…</p> : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="On roll"
          value={String(onRoll.length)}
          hint={`${exited.length} inactive · ${staff.length} total records`}
        />
        <Stat
          label="Present today"
          value={`${presentToday}/${onRoll.length}`}
          hint={`${countBy(todays, "absent")} absent · ${countBy(todays, "leave")} on leave`}
        />
        <Stat
          label="Payroll — net"
          value={inr(net)}
          hint={`${paySlips.length} slips · ${paidOut.length} paid`}
        />
        <Stat
          label="Pending leave"
          value={String(pendingLeaves.length)}
          hint={`${approvedThisMonth.length} approved this month`}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="New joiners" value={String(joiners.length)} hint={monthLabel(period)} />
        <Stat
          label="Attendance rate"
          value={`${presentRate}%`}
          hint={`${presentMonth} of ${workedMonth.length} working entries`}
        />
        <Stat
          label="Avg performance"
          value={revs.length > 0 ? `${avgRating.toFixed(1)}/5` : "—"}
          hint={`${revs.length} reviews this month`}
        />
        <Stat
          label="Hiring"
          value={String(openOffers.length)}
          hint={`${acceptedOffers.length} offers accepted overall`}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className={card}>
          <h2 className="text-section">Attendance mix — {monthLabel(period)}</h2>
          <div className="mt-4 space-y-3">
            {ATTENDANCE_STATUSES.map((s) => (
              <Bar
                key={s.value}
                label={s.label}
                value={countBy(att, s.value)}
                total={att.length}
              />
            ))}
            {att.length === 0 ? (
              <p className="text-muted-foreground text-sm">No attendance marked yet.</p>
            ) : null}
          </div>
        </section>

        <section className={card}>
          <h2 className="text-section">Salary summary — {monthLabel(period)}</h2>
          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Gross (basic + HRA + allowances)</dt>
              <dd className="font-medium">{inr(gross)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Deductions</dt>
              <dd className="font-medium">- {inr(deductions)}</dd>
            </div>
            <div className="border-border flex justify-between border-t pt-3">
              <dt>Net payable</dt>
              <dd className="font-semibold">{inr(net)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Paid out</dt>
              <dd className="font-medium">
                {inr(paidOut.reduce((s, x) => s + netPay(x), 0))}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Awaiting payout</dt>
              <dd className="font-medium">
                {inr(pendingPay.reduce((s, x) => s + netPay(x), 0))} · {pendingPay.length} slips
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Average pay per employee</dt>
              <dd className="font-medium">{inr(avgCtc)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Slips not generated</dt>
              <dd className="font-medium">
                {Math.max(onRoll.length - paySlips.length, 0)} of {onRoll.length}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      <section className={card}>
        <h2 className="text-section">Department headcount</h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-muted-foreground text-left text-xs uppercase">
              <tr>
                <th className="py-2 pr-4">Department</th>
                <th className="py-2 pr-4">Head</th>
                <th className="py-2 pr-4">On roll</th>
                <th className="py-2">Payroll ({monthLabel(period)})</th>
              </tr>
            </thead>
            <tbody>
              {deptRows.map((d) => (
                <tr key={d.id} className="border-border border-t">
                  <td className="py-2.5 pr-4 font-medium">{d.name}</td>
                  <td className="text-muted-foreground py-2.5 pr-4">{d.head}</td>
                  <td className="py-2.5 pr-4">{d.count}</td>
                  <td className="py-2.5">{inr(d.payroll)}</td>
                </tr>
              ))}
              {unassigned > 0 ? (
                <tr className="border-border border-t">
                  <td className="text-muted-foreground py-2.5 pr-4">No department</td>
                  <td className="py-2.5 pr-4">—</td>
                  <td className="py-2.5 pr-4">{unassigned}</td>
                  <td className="py-2.5">—</td>
                </tr>
              ) : null}
              {deptRows.length === 0 && unassigned === 0 ? (
                <tr>
                  <td className="text-muted-foreground py-3" colSpan={4}>
                    No departments yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className={card}>
          <h2 className="text-section">Pending leave approvals</h2>
          <ul className="mt-4 space-y-3 text-sm">
            {pendingLeaves.slice(0, 6).map((l) => (
              <li key={l.id} className="border-border border-b pb-3 last:border-0 last:pb-0">
                <p className="font-medium">{nameOf(staff, l.user_id)}</p>
                <p className="text-muted-foreground text-xs">
                  {leaveTypeLabel(l.leave_type)} · {l.start_date} → {l.end_date}
                </p>
              </li>
            ))}
            {pendingLeaves.length === 0 ? (
              <li className="text-muted-foreground">Nothing waiting on you.</li>
            ) : null}
          </ul>
        </section>

        <section className={card}>
          <h2 className="text-section">New joiners</h2>
          <ul className="mt-4 space-y-3 text-sm">
            {joiners.slice(0, 6).map((e) => (
              <li key={e.id} className="border-border border-b pb-3 last:border-0 last:pb-0">
                <p className="font-medium">{e.full_name || e.email}</p>
                <p className="text-muted-foreground text-xs">
                  {e.designation || "—"} · joined {e.joined_on}
                </p>
              </li>
            ))}
            {joiners.length === 0 ? (
              <li className="text-muted-foreground">No joiners this month.</li>
            ) : null}
          </ul>
        </section>

        <section className={card}>
          <h2 className="text-section">Today’s attendance</h2>
          <ul className="mt-4 space-y-3 text-sm">
            {todays.slice(0, 6).map((a) => (
              <li key={a.id} className="border-border border-b pb-3 last:border-0 last:pb-0">
                <p className="font-medium">{nameOf(staff, a.user_id)}</p>
                <p className="text-muted-foreground text-xs">
                  {attendanceLabel(a.status)}
                  {a.check_in ? ` · in ${a.check_in}` : ""}
                  {a.check_out ? ` · out ${a.check_out}` : ""}
                </p>
              </li>
            ))}
            {todays.length === 0 ? (
              <li className="text-muted-foreground">Nothing marked for today yet.</li>
            ) : null}
          </ul>
        </section>
      </div>
    </div>
  );
}
