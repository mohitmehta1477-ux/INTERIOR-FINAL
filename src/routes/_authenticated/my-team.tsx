import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { hostingerOps, useCrmFn } from "@/lib/crm/hostinger-ops";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { AppShell, useCurrentUser } from "@/components/crm/AppShell";
import { Label } from "@/components/ui/label";
import { db } from "@/lib/crm/db";
import {
  attendanceLabel,
  inr,
  leaveTypeLabel,
  monthLabel,
  monthStart,
  netPay,
} from "@/lib/crm/hrms";
import { employeeRoleLabel, type Employee } from "@/lib/crm/types";
import { salesPosition, validSalesParent } from "@/lib/crm/sales-position.mjs";
import { reassignTeamManager } from "@/lib/team.functions";

export const Route = createFileRoute("/_authenticated/my-team")({
  head: () => ({
    meta: [
      { title: "My details & my team — Interior Home Expert CRM" },
      {
        name: "description",
        content:
          "Your profile, attendance, leave and payroll summary plus read-only details of every member of your team.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { property: "og:title", content: "My details & my team — Interior Home Expert CRM" },
      {
        property: "og:description",
        content:
          "Your profile, attendance, leave and payroll summary plus read-only details of every member of your team.",
      },
    ],
  }),
  component: MyTeamPage,
});

const field =
  "border-border bg-card hover:border-foreground/20 focus-visible:border-primary/40 focus-visible:ring-primary/10 h-11 w-full rounded-lg border px-3.5 text-sm transition-all duration-300 outline-none focus-visible:ring-4";
const card = "panel p-6";

const TABS = [
  { id: "me", label: "My details" },
  { id: "team", label: "My team" },
] as const;
type Tab = (typeof TABS)[number]["id"];

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border/60 py-2 last:border-0">
      <span className="text-muted-foreground text-xs uppercase tracking-wide">{label}</span>
      <span className="text-sm font-medium">{value || "—"}</span>
    </div>
  );
}

function nameOf(list: Employee[], id: string | null | undefined) {
  if (!id) return "—";
  return list.find((e) => e.id === id)?.full_name || "Unknown";
}

/** Everyone under `id` in the reporting chain — a manager can't be moved under them. */
function downlineOf(list: Employee[], id: string) {
  const out = new Set<string>();
  const walk = (parent: string) => {
    for (const e of list) {
      if (e.manager_id === parent && !out.has(e.id)) {
        out.add(e.id);
        walk(e.id);
      }
    }
  };
  walk(id);
  return out;
}

function MyTeamPage() {
  const qc = useQueryClient();
  const me = useCurrentUser();
  const [tab, setTab] = useState<Tab>("me");
  const [month, setMonth] = useState(monthStart().slice(0, 7));
  const period = `${month}-01`;

  const employeesQuery = useQuery({ queryKey: ["employees"], queryFn: () => db.listEmployees() });
  const deptQuery = useQuery({ queryKey: ["departments"], queryFn: () => db.listDepartments() });
  const attendanceQuery = useQuery({
    queryKey: ["attendance", month],
    queryFn: () => db.listAttendance(period),
  });
  const leavesQuery = useQuery({ queryKey: ["leaves"], queryFn: () => db.listLeaves() });
  const slipsQuery = useQuery({
    queryKey: ["salary-slips", month],
    queryFn: () => db.listSalarySlips(period),
    retry: false,
  });
  const reviewsQuery = useQuery({
    queryKey: ["reviews", month],
    queryFn: () => db.listReviews(period),
    retry: false,
  });

  const employees = useMemo(() => employeesQuery.data ?? [], [employeesQuery.data]);
  const departments = deptQuery.data ?? [];
  const attendance = attendanceQuery.data ?? [];
  const leaves = leavesQuery.data ?? [];
  const slips = slipsQuery.data ?? [];
  const reviews = reviewsQuery.data ?? [];

  const myId = me.data?.id ?? "";
  const myProfile = me.data?.profile ?? null;
  const canManage = me.data?.canManageTeam ?? false;
  const canReassign = canManage && (!(me.data?.roles.includes('hr_executive') ?? false) || (me.data?.roles.includes('hr_head') ?? false) || (me.data?.isSuperAdmin ?? false));
  const deptName = (id: string | null) => departments.find((d) => d.id === id)?.name ?? "—";

  // My team = same department, plus anybody reporting into me (direct or indirect).
  // Super admin sees the whole organisation.
  const isSuperAdmin = me.data?.isSuperAdmin ?? false;
  const team = useMemo(() => {
    if (!myId) return [] as Employee[];
    if (isSuperAdmin) return employees.filter((e) => e.id !== myId);
    const mine = downlineOf(employees, myId);
    return employees.filter(
      (e) =>
        e.id !== myId &&
        (mine.has(e.id) ||
          (myProfile?.department_id ? e.department_id === myProfile.department_id : false)),
    );
  }, [employees, myId, myProfile?.department_id, isSuperAdmin]);


  const reassign = useCrmFn(reassignTeamManager, hostingerOps.reassignTeamManager);
  const reassignMutation = useMutation({
    mutationFn: (input: { userId: string; managerId: string | null }) =>
      reassign({ data: input }),
    onSuccess: () => {
      toast.success("Reporting manager updated");
      void qc.invalidateQueries({ queryKey: ["employees"] });
      void qc.invalidateQueries({ queryKey: ["team"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const myAttendance = attendance.filter((a) => a.user_id === myId);
  const myLeaves = leaves.filter((l) => l.user_id === myId);
  const mySlip = slips.find((s) => s.user_id === myId) ?? null;
  const myReview = reviews.find((r) => r.user_id === myId) ?? null;

  const attendanceCounts = (userId: string) => {
    const rows = attendance.filter((a) => a.user_id === userId);
    const present = rows.filter((r) => r.status === "present").length;
    const half = rows.filter((r) => r.status === "half_day").length;
    const absent = rows.filter((r) => r.status === "absent").length;
    const onLeave = rows.filter((r) => r.status === "leave").length;
    return { present, half, absent, onLeave, total: rows.length };
  };

  if (me.isLoading) {
    return (
      <AppShell>
        <p className="loading-state text-muted-foreground text-sm">Loading…</p>
      </AppShell>
    );
  }

  const mine = attendanceCounts(myId);

  return (
    <AppShell>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">People</p>
          <h1 className="mt-1.5 text-display">My details &amp; my team</h1>
          <p className="text-muted-foreground mt-3 text-sm">
            Your own record for {monthLabel(period)} and read-only details of everyone in your
            team.
          </p>
        </div>
        <div>
          <Label className="text-xs">Period</Label>
          <input
            type="month"
            className={field}
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          />
        </div>
      </header>

      <nav className="mt-6 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-full border px-4 py-2 text-sm transition-colors ${
              tab === t.id
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {tab === "me" ? (
        <section className="mt-6 grid gap-6 lg:grid-cols-2">
          <div className={card}>
            <h2 className="text-lg font-semibold">Profile</h2>
            <div className="mt-4">
              <Row label="Name" value={myProfile?.full_name ?? ""} />
              <Row label="Employee code" value={myProfile?.employee_code ?? ""} />
              <Row label="Designation" value={myProfile?.designation ?? ""} />
              <Row label="Team" value={deptName(myProfile?.department_id ?? null)} />
              <Row label="Reports to" value={nameOf(employees, myProfile?.manager_id ?? null)} />
              <Row label="Email" value={myProfile?.email ?? ""} />
              <Row label="Professional number" value={myProfile?.phone ?? ""} />
              <Row label="Joined on" value={myProfile?.joined_on ?? ""} />
              <Row
                label="Designation"
                value={employeeRoleLabel(me.data?.roles ?? [], myProfile?.designation)}
              />
            </div>
          </div>

          <div className={card}>
            <h2 className="text-lg font-semibold">Attendance — {monthLabel(period)}</h2>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: "Present", value: mine.present },
                { label: "Half day", value: mine.half },
                { label: "On leave", value: mine.onLeave },
                { label: "Absent", value: mine.absent },
              ].map((s) => (
                <div key={s.label} className="border-border rounded-lg border p-3">
                  <p className="text-muted-foreground text-xs">{s.label}</p>
                  <p className="mt-1 text-xl font-semibold">{s.value}</p>
                </div>
              ))}
            </div>
            {myAttendance.length === 0 ? (
              <p className="text-muted-foreground mt-4 text-sm">
                No attendance marked for this month yet.
              </p>
            ) : (
              <ul className="mt-4 space-y-1 text-sm">
                {myAttendance.slice(0, 8).map((a) => (
                  <li key={a.id} className="flex justify-between">
                    <span>{a.work_date}</span>
                    <span className="text-muted-foreground">{attendanceLabel(a.status)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className={card}>
            <h2 className="text-lg font-semibold">My leave</h2>
            {myLeaves.length === 0 ? (
              <p className="text-muted-foreground mt-3 text-sm">No leave requests yet.</p>
            ) : (
              <ul className="mt-3 space-y-2 text-sm">
                {myLeaves.slice(0, 8).map((l) => (
                  <li key={l.id} className="flex flex-wrap justify-between gap-2">
                    <span>
                      {leaveTypeLabel(l.leave_type)} · {l.start_date} → {l.end_date}
                    </span>
                    <span className="text-muted-foreground capitalize">{l.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className={card}>
            <h2 className="text-lg font-semibold">Payroll &amp; performance</h2>
            <div className="mt-3">
              <Row
                label="Net pay"
                value={mySlip ? `${inr(netPay(mySlip))} (${mySlip.status})` : "Not published"}
              />
              <Row label="Days paid" value={mySlip ? String(mySlip.days_paid) : ""} />
              <Row
                label="Review rating"
                value={myReview ? `${myReview.rating} / 5` : "Not reviewed"}
              />
              <Row label="Goals met" value={myReview?.goals_met != null ? String(myReview.goals_met) : ""} />
              <Row label="Strengths" value={myReview?.strengths ?? ""} />
              <Row label="Improvements" value={myReview?.improvements ?? ""} />
            </div>
          </div>
        </section>
      ) : (
        <section className={`${card} mt-6`}>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">My team</h2>
              <p className="text-muted-foreground mt-1 text-sm">
                {team.length} member{team.length === 1 ? "" : "s"} · read-only details
                {canReassign ? " · you may change reporting managers inside your team" : ""}
              </p>
            </div>
          </div>

          {employeesQuery.isLoading ? (
            <p className="loading-state text-muted-foreground mt-4 text-sm">Loading team…</p>
          ) : team.length === 0 ? (
            <p className="text-muted-foreground mt-4 text-sm">
              No team members visible for your account.
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[900px] text-sm">
                <thead className="text-muted-foreground text-left text-xs uppercase">
                  <tr>
                    <th className="py-2 pr-3">Member</th>
                    <th className="py-2 pr-3">Designation</th>
                    <th className="py-2 pr-3">Contact</th>
                    <th className="py-2 pr-3">Attendance</th>
                    <th className="py-2 pr-3">Leave</th>
                    <th className="py-2 pr-3">Reports to</th>
                  </tr>
                </thead>
                <tbody>
                  {team.map((m) => {
                    const c = attendanceCounts(m.id);
                    const pending = leaves.filter(
                      (l) => l.user_id === m.id && l.status === "pending",
                    ).length;
                    const blocked = downlineOf(employees, m.id);
                    const salesTeam = departments.find((d) => d.id === m.department_id);
                    const validManager = (o: Employee) => salesTeam?.name.trim().toLowerCase() !== "sales" || (
                      o.department_id === m.department_id && validSalesParent(
                        salesPosition({ title: m.designation, is_head: m.id === salesTeam.head_id || m.roles.includes("sales_head") }),
                        salesPosition({ title: o.designation, is_head: o.id === salesTeam.head_id || o.roles.includes("sales_head") }),
                      )
                    );
                    const options = team.filter((o) => o.id !== m.id && !blocked.has(o.id) && validManager(o));
                    const selfOption = employees.find((o) => o.id === myId);
                    const isSuperAdmin = m.roles.includes("super_admin");
                    return (
                      <tr key={m.id} className="border-border/60 border-t align-top">
                        <td className="py-3 pr-3">
                          <p className="font-medium">{m.full_name || "Unnamed"}</p>
                          <p className="text-muted-foreground text-xs">
                            {m.employee_code || "—"} · {deptName(m.department_id)}
                          </p>
                          <p className="text-muted-foreground text-xs">
                            {employeeRoleLabel(m.roles, m.designation) || "No role"}
                          </p>
                        </td>
                        <td className="py-3 pr-3">{m.designation || "—"}</td>
                        <td className="py-3 pr-3">
                          <p>{m.email || "—"}</p>
                          <p className="text-muted-foreground text-xs">Professional: {m.phone || "—"}</p>
                        </td>
                        <td className="py-3 pr-3">
                          {c.total === 0 ? (
                            <span className="text-muted-foreground">Not marked</span>
                          ) : (
                            <span>
                              {c.present}P · {c.half}H · {c.onLeave}L · {c.absent}A
                            </span>
                          )}
                        </td>
                        <td className="py-3 pr-3">
                          {pending > 0 ? `${pending} pending` : "—"}
                        </td>
                        <td className="py-3 pr-3">
                          {canReassign && !isSuperAdmin ? (
                            <select
                              className={field}
                              value={m.manager_id ?? ""}
                              disabled={reassignMutation.isPending}
                              onChange={(e) =>
                                reassignMutation.mutate({
                                  userId: m.id,
                                  managerId: e.target.value || null,
                                })
                              }
                            >
                              <option value="">Automatic (team rule)</option>
                              {options.map((o) => (
                                <option key={o.id} value={o.id}>
                                  {o.full_name || o.email || o.id.slice(0, 8)}
                                </option>
                              ))}
                              {selfOption && validManager(selfOption) && <option value={myId}>Me ({myProfile?.full_name ?? "myself"})</option>}
                            </select>
                          ) : (
                            nameOf(employees, m.manager_id)
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </AppShell>
  );
}
