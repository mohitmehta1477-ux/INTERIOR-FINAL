import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { AppShell, useCurrentUser } from "@/components/crm/AppShell";
import { PageHeader } from "@/components/crm/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db } from "@/lib/crm/db";
import {
  PERM_ACTIONS,
  PERM_MODULES,
  expiryLabel,
  isActive,
  type PermAction,
  type PermModule,
  type UserPermission,
} from "@/lib/crm/permissions";
import { roleLabel, type Employee } from "@/lib/crm/types";

export const Route = createFileRoute("/_authenticated/permissions")({
  head: () => ({
    meta: [
      { title: "Permissions — Interior Home Expert CRM" },
      {
        name: "description",
        content:
          "Grant view, create, edit, delete and export rights per module — permanently or for a limited time.",
      },
      { property: "og:title", content: "Permissions — Interior Home Expert CRM" },
      {
        property: "og:description",
        content:
          "Super admins control every team; team heads control only their own people.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PermissionsPage,
});

const field = "border-border bg-background h-10 w-full rounded-md border px-3 text-sm";

const DURATIONS: { label: string; hours: number | null }[] = [
  { label: "Permanent", hours: null },
  { label: "1 hour", hours: 1 },
  { label: "4 hours", hours: 4 },
  { label: "Today (8h)", hours: 8 },
  { label: "1 day", hours: 24 },
  { label: "3 days", hours: 72 },
  { label: "7 days", hours: 168 },
];

function PermissionsPage() {
  const qc = useQueryClient();
  const me = useCurrentUser();

  const employeesQuery = useQuery({ queryKey: ["team"], queryFn: () => db.listEmployees() });
  const deptQuery = useQuery({ queryKey: ["departments"], queryFn: () => db.listDepartments() });
  const permsQuery = useQuery({
    queryKey: ["permissions"],
    queryFn: () => db.listPermissions(),
  });

  const employees = employeesQuery.data ?? [];
  const departments = deptQuery.data ?? [];
  const perms = permsQuery.data ?? [];

  const meId = me.data?.id ?? null;
  const isAdmin = me.data?.isSuperAdmin ?? false;
  const myDept = me.data?.profile?.department_id ?? null;
  const myRoles = me.data?.roles ?? [];
  const isHead =
    myRoles.includes("team_head") ||
    myRoles.includes("sales_head") ||
    myRoles.includes("finance_head") ||
    departments.some((d) => d.head_id === meId);

  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [durationHours, setDurationHours] = useState<number | null>(null);
  const [note, setNote] = useState("");

  /** Mirrors the database rule `can_grant_permission`. */
  const canGrantTo = (emp: Employee) => {
    if (!meId) return false;
    if (isAdmin) return emp.id !== meId;
    if (emp.id === meId) return false;
    if (emp.roles.includes("super_admin")) return false;
    if (emp.manager_id === meId) return true;
    const headOfDept = departments.some(
      (d) => d.head_id === meId && d.id === emp.department_id,
    );
    if (headOfDept) return true;
    return (
      isHead && myDept != null && emp.department_id === myDept
    );
  };

  const manageable = useMemo(
    () => employees.filter(canGrantTo),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [employees, departments, meId, isAdmin, myDept, myRoles.join(",")],
  );

  const filtered = manageable.filter((e) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      (e.full_name ?? "").toLowerCase().includes(q) ||
      (e.email ?? "").toLowerCase().includes(q) ||
      (e.designation ?? "").toLowerCase().includes(q)
    );
  });

  const selected = manageable.find((e) => e.id === selectedId) ?? null;
  const deptName = (id: string | null) => departments.find((d) => d.id === id)?.name ?? "—";

  const permOf = (userId: string, m: PermModule, a: PermAction): UserPermission | null =>
    perms.find((p) => p.user_id === userId && p.module === m && p.action === a) ?? null;

  const grant = useMutation({
    mutationFn: async (input: {
      user_id: string;
      module: PermModule;
      action: PermAction;
    }) => {
      const expires_at =
        durationHours == null
          ? null
          : new Date(Date.now() + durationHours * 3600_000).toISOString();
      await db.grantPermission({ ...input, expires_at, note: note.trim() || null });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["permissions"] });
      void qc.invalidateQueries({ queryKey: ["my-permissions"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const revoke = useMutation({
    mutationFn: (input: { user_id: string; module: PermModule; action: PermAction }) =>
      db.revokePermission(input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["permissions"] });
      void qc.invalidateQueries({ queryKey: ["my-permissions"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const toggle = (m: PermModule, a: PermAction) => {
    if (!selected) return;
    const existing = permOf(selected.id, m, a);
    if (existing) revoke.mutate({ user_id: selected.id, module: m, action: a });
    else grant.mutate({ user_id: selected.id, module: m, action: a });
  };

  const grantWholeModule = (m: PermModule) => {
    if (!selected) return;
    for (const a of PERM_ACTIONS) {
      if (!permOf(selected.id, m, a.value))
        grant.mutate({ user_id: selected.id, module: m, action: a.value });
    }
  };

  const clearModule = (m: PermModule) => {
    if (!selected) return;
    for (const a of PERM_ACTIONS) {
      if (permOf(selected.id, m, a.value))
        revoke.mutate({ user_id: selected.id, module: m, action: a.value });
    }
  };

  const canManageAnyone = isAdmin || manageable.length > 0;

  return (
    <AppShell>
      <PageHeader
        eyebrow="Studio"
        title="Permissions"
        subtitle={
          isAdmin
            ? "You control every team. Anything you grant appears in that person's own panel — permanently or only for the time you choose."
            : "You can set rights for your own team only. Grant a person extra access for a few hours or days; it expires on its own."
        }
      />

      {!canManageAnyone && (
        <p className="text-muted-foreground mt-6 text-sm">
          Nobody is under you yet, so there is nothing to grant. Your head or a super
          admin manages your access.
        </p>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[300px_1fr]">
        <section className="panel p-5">
          <h2 className="text-section">
            {isAdmin ? "Everyone" : "My team"}
          </h2>
          <Input
            className="mt-3"
            placeholder="Search name, email, designation"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="mt-3 space-y-1">
            {filtered.map((e) => {
              const active = perms.filter((p) => p.user_id === e.id && isActive(p)).length;
              return (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => setSelectedId(e.id)}
                  className={`hairline w-full rounded-md border px-3 py-2 text-left transition-colors ${
                    selectedId === e.id ? "border-primary bg-primary/5" : "hover:bg-secondary"
                  }`}
                >
                  <p className="text-sm font-medium">{e.full_name || e.email}</p>
                  <p className="text-muted-foreground text-xs">
                    {e.designation || "No designation"} · {deptName(e.department_id)}
                  </p>
                  <p className="text-muted-foreground mt-0.5 text-[11px]">
                    {active} active permission{active === 1 ? "" : "s"}
                  </p>
                </button>
              );
            })}
            {filtered.length === 0 && (
              <p className="text-muted-foreground text-sm">No people match.</p>
            )}
          </div>
        </section>

        <section className="panel p-5 sm:p-6">
          {!selected && (
            <p className="text-muted-foreground text-sm">
              Pick a person on the left to set what they can view, create, edit, delete or
              export.
            </p>
          )}

          {selected && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-section">{selected.full_name || selected.email}</h2>
                  <p className="text-muted-foreground mt-1 text-sm">
                    {selected.designation || "No designation"} ·{" "}
                    {deptName(selected.department_id)}
                    {selected.roles.length
                      ? ` · ${selected.roles.map(roleLabel).join(' · ')}`
                      : ""}
                  </p>
                </div>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="dur">New grants last for</Label>
                  <select
                    id="dur"
                    className={field}
                    value={durationHours == null ? "perm" : String(durationHours)}
                    onChange={(e) =>
                      setDurationHours(e.target.value === "perm" ? null : Number(e.target.value))
                    }
                  >
                    {DURATIONS.map((d) => (
                      <option key={d.label} value={d.hours == null ? "perm" : String(d.hours)}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-muted-foreground text-xs">
                    Temporary rights disappear automatically when the time is over.
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="note">Reason (optional)</Label>
                  <Input
                    id="note"
                    value={note}
                    placeholder="e.g. covering for Rahul this week"
                    onChange={(e) => setNote(e.target.value)}
                  />
                </div>
              </div>

              <div className="mt-6 overflow-x-auto">
                <table className="w-full min-w-[620px] text-sm">
                  <thead>
                    <tr className="text-muted-foreground text-left text-xs tracking-[0.08em] uppercase">
                      <th className="py-2 pr-3 font-semibold">Module</th>
                      {PERM_ACTIONS.map((a) => (
                        <th key={a.value} className="px-2 py-2 text-center font-semibold">
                          {a.label}
                        </th>
                      ))}
                      <th className="px-2 py-2 text-right font-semibold">All / none</th>
                    </tr>
                  </thead>
                  <tbody>
                    {PERM_MODULES.map((m) => {
                      const rowPerms = PERM_ACTIONS.map((a) =>
                        permOf(selected.id, m.value, a.value),
                      );
                      const anyTemp = rowPerms.find((p) => p?.expires_at);
                      return (
                        <tr key={m.value} className="hairline border-t">
                          <td className="py-2.5 pr-3">
                            <span className="font-medium">{m.label}</span>
                            {anyTemp && (
                              <span className="text-primary ml-2 text-[11px]">
                                {expiryLabel(anyTemp)}
                              </span>
                            )}
                          </td>
                          {PERM_ACTIONS.map((a, i) => {
                            const p = rowPerms[i];
                            return (
                              <td key={a.value} className="px-2 py-2.5 text-center">
                                <input
                                  type="checkbox"
                                  aria-label={`${m.label} ${a.label}`}
                                  checked={Boolean(p && isActive(p))}
                                  onChange={() => toggle(m.value, a.value)}
                                />
                              </td>
                            );
                          })}
                          <td className="px-2 py-2.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              className="text-primary text-xs underline underline-offset-2"
                              onClick={() => grantWholeModule(m.value)}
                            >
                              All
                            </button>
                            <span className="text-muted-foreground mx-1.5 text-xs">/</span>
                            <button
                              type="button"
                              className="text-muted-foreground text-xs underline underline-offset-2"
                              onClick={() => clearModule(m.value)}
                            >
                              None
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mt-6">
                <h3 className="text-sm font-semibold">Currently granted</h3>
                <div className="mt-2 flex flex-wrap gap-2">
                  {perms
                    .filter((p) => p.user_id === selected.id)
                    .map((p) => (
                      <span
                        key={p.id}
                        className={`hairline inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs ${
                          isActive(p) ? "" : "text-muted-foreground line-through"
                        }`}
                      >
                        {PERM_MODULES.find((m) => m.value === p.module)?.label ?? p.module} ·{" "}
                        {p.action} · {expiryLabel(p)}
                        <button
                          type="button"
                          className="text-destructive"
                          onClick={() =>
                            revoke.mutate({
                              user_id: p.user_id,
                              module: p.module,
                              action: p.action,
                            })
                          }
                        >
                          ✕
                        </button>
                      </span>
                    ))}
                  {perms.filter((p) => p.user_id === selected.id).length === 0 && (
                    <p className="text-muted-foreground text-sm">
                      No extra permissions yet — only their role-based access.
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-6">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => qc.invalidateQueries({ queryKey: ["permissions"] })}
                >
                  Refresh
                </Button>
              </div>
            </>
          )}
        </section>
      </div>
    </AppShell>
  );
}
