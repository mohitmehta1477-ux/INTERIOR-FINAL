import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { AppShell, useCurrentUser } from "@/components/crm/AppShell";
import { PageHeader } from "@/components/crm/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db } from "@/lib/crm/db";
import {
  canPlace as canPlaceFn,
  eligibleManagers as eligibleManagersFn,
  visibleTreePeople,
  type Viewer,
} from "@/lib/crm/placement";
import { ROLES, employeeRoleLabel, type Employee } from "@/lib/crm/types";

export const Route = createFileRoute("/_authenticated/team")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Team & permissions — Interior Home Expert CRM" },
      {
        name: "description",
        content: "Manage sales heads, executives, reporting lines and access rights.",
      },
      { property: "og:title", content: "Team & permissions — Interior Home Expert CRM" },
      {
        property: "og:description",
        content: "Manage sales heads, executives, reporting lines and access rights.",
      },
    ],
  }),
  component: TeamPage,
});

const field = "border-border bg-background h-10 w-full rounded-md border px-3 text-sm";

function TeamPage() {
  const qc = useQueryClient();
  const me = useCurrentUser();
  const employeesQuery = useQuery({
    queryKey: ["team"],
    queryFn: () => db.listEmployees(),
  });
  const deptQuery = useQuery({
    queryKey: ["departments"],
    queryFn: () => db.listDepartments(),
  });
  const leadsQuery = useQuery({ queryKey: ["leads"], queryFn: () => db.listLeads() });
  const [editing, setEditing] = useState<Employee | null>(null);

  const employees = employeesQuery.data ?? [];
  const departments = deptQuery.data ?? [];
  const isAdmin = me.data?.isSuperAdmin ?? false;
  const canManage = me.data?.canManageTeam ?? false;

  const saveMutation = useMutation({
    mutationFn: async (emp: Employee) => {
      await db.updateEmployee(emp.id, {
        full_name: emp.full_name,
        employee_code: emp.employee_code,
        designation: emp.designation,
        phone: emp.phone,
        is_active: emp.is_active,
        ...(canPlace(emp)
          ? {
              manager_locked: emp.manager_locked,
              manager_id: emp.manager_locked ? emp.manager_id : null,
            }
          : {}),
      });
      if (isAdmin) await db.setRoles(emp.id, emp.roles);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["team"] });
      setEditing(null);
      toast.success("Employee updated");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deptName = (id: string | null) =>
    departments.find((d) => d.id === id)?.name ?? "—";
  const nameOf = (id: string | null) =>
    employees.find((e) => e.id === id)?.full_name || "—";

  const myDept = me.data?.profile?.department_id ?? null;
  const viewer: Viewer = {
    id: me.data?.id ?? null,
    isAdmin,
    canManage,
    departmentId: myDept,
  };
  const canPlace = (emp: Employee) => canPlaceFn(viewer, emp);
  const eligibleManagers = (emp: Employee) =>
    eligibleManagersFn(viewer, employees, emp);

  const treePeople = visibleTreePeople(viewer, employees);
  const idSet = new Set(treePeople.map((e) => e.id));
  const roots = treePeople.filter((e) => !e.manager_id || !idSet.has(e.manager_id));
  const childrenOf = (id: string) => treePeople.filter((e) => e.manager_id === id);

  const renderNode = (emp: Employee, depth: number) => (
    <div key={emp.id}>
      <div
        className="hairline flex flex-wrap items-center gap-2 rounded-md border px-3 py-2"
        style={{ marginLeft: depth * 20 }}
      >
        <span className="text-sm font-medium">{emp.full_name || emp.email}</span>
        <span className="text-muted-foreground text-xs">
          {emp.designation || "No designation"} · {deptName(emp.department_id)}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-[0.08em] uppercase ${
            emp.manager_locked
              ? "bg-primary/10 text-primary"
              : "bg-muted text-muted-foreground"
          }`}
        >
          {emp.manager_locked ? "Manual" : "Auto"}
        </span>
        {canPlace(emp) && (
          <button
            type="button"
            className="text-primary ml-auto text-xs underline underline-offset-2"
            onClick={() => setEditing(emp)}
          >
            Change head
          </button>
        )}
      </div>
      <div className="mt-1 space-y-1">
        {childrenOf(emp.id).map((c) => renderNode(c, depth + 1))}
      </div>
    </div>
  );


  return (
    <AppShell>
      <PageHeader
        eyebrow="Studio"
        title="Team & permissions"
        subtitle={`${employees.length} people · reporting lines decide who can see whose leads.`}
      />

      {canManage && (
        <section className="panel mt-6 p-6">
          <h2 className="text-section">My team</h2>
          <p className="text-muted-foreground mt-1 text-sm">
            Everyone reporting to you, with their current workload.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {employees
              .filter((e) => e.manager_id === me.data?.id)
              .map((e) => {
                const owned = (leadsQuery.data ?? []).filter((l) => l.assigned_to === e.id);
                const open = owned.filter(
                  (l) => !["qualified", "lost", "cancelled"].includes(l.status),
                ).length;
                const won = owned.filter((l) => l.status === "qualified").length;
                return (
                  <div key={e.id} className="hairline rounded-lg border p-4">
                    <p className="font-medium">{e.full_name || e.email}</p>
                    <p className="text-muted-foreground text-xs">
                      {e.designation || "No designation"}
                    </p>
                    <p className="mt-2 text-sm">
                      {owned.length} leads · {open} open · {won} won
                    </p>
                  </div>
                );
              })}
            {employees.filter((e) => e.manager_id === me.data?.id).length === 0 && (
              <p className="text-muted-foreground text-sm">
                Nobody reports to you yet.
              </p>
            )}
          </div>
        </section>
      )}

      {canManage && (
        <section className="panel mt-6 p-6">
          <h2 className="text-section">Reporting structure</h2>
          <p className="text-muted-foreground mt-1 text-sm">
            {isAdmin
              ? "Every team and reporting line in the studio, including heads' manual placements."
              : "Your team's reporting lines. You decide who sits under whom."}
          </p>
          <div className="mt-4 space-y-1">
            {roots.length === 0 && (
              <p className="text-muted-foreground text-sm">No reporting lines yet.</p>
            )}
            {roots.map((r) => renderNode(r, 0))}
          </div>
        </section>
      )}

      {!canManage && (
        <p className="text-muted-foreground mt-4 text-sm">
          You can see your own record here. Your team head or a super admin manages
          reporting lines.
        </p>
      )}


      <div className="mt-8 space-y-3">
        {employees.map((emp) => (
          <article key={emp.id} className="panel-interactive p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-section">
                    {emp.full_name || "Unnamed"}
                  </h2>
                  {(emp.roles.length > 0 || emp.designation) && (
                    <span className="bg-primary/10 text-primary rounded-full px-2.5 py-0.5 text-[10px] font-semibold tracking-[0.08em] uppercase">
                      {employeeRoleLabel(emp.roles, emp.designation)}
                    </span>
                  )}
                  {!emp.is_active && (
                    <span className="bg-muted text-muted-foreground rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                      Inactive
                    </span>
                  )}
                </div>
                <p className="text-muted-foreground mt-1.5 text-sm">
                  {emp.designation || "No designation"} · {deptName(emp.department_id)}
                  {emp.employee_code ? ` · ${emp.employee_code}` : ""}
                </p>
                <p className="text-muted-foreground mt-1 text-sm">
                  Reports to {nameOf(emp.manager_id)}
                  {emp.phone ? ` · Professional: ${emp.phone}` : ""}
                </p>
              </div>
              {(isAdmin || canPlace(emp) || emp.id === me.data?.id) && (
                <Button variant="outline" size="sm" onClick={() => setEditing(emp)}>
                  Edit
                </Button>
              )}
            </div>
          </article>
        ))}
      </div>

      {editing && (
        <div className="panel shadow-raised mt-6 p-6">
          <h2 className="text-section">
            Editing {editing.full_name || "employee"}
          </h2>
          <form
            className="mt-4 grid gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              saveMutation.mutate(editing);
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="fn">Full name</Label>
              <Input
                id="fn"
                value={editing.full_name ?? ""}
                onChange={(e) => setEditing({ ...editing, full_name: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="code">Employee code</Label>
              <Input
                id="code"
                value={editing.employee_code ?? ""}
                onChange={(e) =>
                  setEditing({ ...editing, employee_code: e.target.value })
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="desig">Designation</Label>
              <Input
                id="desig"
                value={editing.designation ?? ""}
                onChange={(e) => setEditing({ ...editing, designation: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ph">Professional number</Label>
              <Input
                id="ph"
                type="tel"
                value={editing.phone ?? ""}
                onChange={(e) => setEditing({ ...editing, phone: e.target.value })}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="head">Reporting head</Label>
              {canPlace(editing) ? (
                <>
                  <select
                    id="head"
                    className={field}
                    value={editing.manager_locked ? (editing.manager_id ?? "none") : "auto"}
                    onChange={(e) => {
                      const v = e.target.value;
                      setEditing({
                        ...editing,
                        manager_locked: v !== "auto",
                        manager_id: v === "auto" || v === "none" ? null : v,
                      });
                    }}
                  >
                    <option value="auto">
                      Automatic — follow team &amp; designation ({nameOf(editing.manager_id)})
                    </option>
                    <option value="none">No reporting head (top of the team)</option>
                    {eligibleManagers(editing).map((m) => (
                      <option key={m.id} value={m.id}>
                        {(m.full_name || m.email) ?? "Unnamed"}
                        {m.designation ? ` · ${m.designation}` : ""} ·{" "}
                        {deptName(m.department_id)}
                      </option>
                    ))}
                  </select>
                  <p className="text-muted-foreground text-xs">
                    {editing.department_id
                      ? `${deptName(editing.department_id)} · ${editing.designation || "No designation"}`
                      : "No team"}
                    . Pick anyone from your team to place this person under them. Choose
                    Automatic to fall back to the designation ladder.
                  </p>
                </>
              ) : (
                <>
                  <p className="text-muted-foreground text-sm">
                    {deptName(editing.department_id)} ·{" "}
                    {editing.designation || "No designation"} · reports to{" "}
                    {nameOf(editing.manager_id)}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    Your own reporting line is set by your head or a super admin.
                  </p>
                </>
              )}
            </div>



            {isAdmin && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Roles</Label>
                <div className="flex flex-wrap gap-2">
                  {ROLES.map((r) => {
                    const active = editing.roles.includes(r.value);
                    return (
                      <button
                        key={r.value}
                        type="button"
                        onClick={() =>
                          setEditing({
                            ...editing,
                            roles: active
                              ? editing.roles.filter((x) => x !== r.value)
                              : [...editing.roles, r.value],
                          })
                        }
                        className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border hover:bg-secondary"
                        }`}
                      >
                        {r.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 sm:col-span-2">
              <input
                id="active"
                type="checkbox"
                checked={editing.is_active}
                onChange={(e) => setEditing({ ...editing, is_active: e.target.checked })}
              />
              <Label htmlFor="active">Active employee</Label>
            </div>

            <div className="flex gap-2 sm:col-span-2">
              <Button type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending ? "Saving…" : "Save"}
              </Button>
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                Cancel
              </Button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
