import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { db } from "@/lib/crm/db";
import { inr } from "@/lib/crm/hrms";
import { replaceDepartmentHead, replaceEmployeeManager } from "@/lib/crm/hierarchy-updates";
import { hostingerOps, useCrmFn } from "@/lib/crm/hostinger-ops";
import { downlineOf } from "@/lib/crm/placement";
import { salesPosition, validSalesParent } from "@/lib/crm/sales-position.mjs";
import type { Department, Employee } from "@/lib/crm/types";
import { reassignTeamManager } from "@/lib/team.functions";
import { HierarchyCheckCard } from "./HierarchyCheckCard";
import { card, field, useEmployees, nameOf } from "./shared";
import { toNumber } from "@/lib/checked";

/** Every screen that shows a team head or a reporting line reloads, so the earlier assignment is not shown anywhere. */
const HIERARCHY_VIEWS = ["departments", "employees", "team", "me", "social-team", "social-board", "hierarchy-check"];
async function refreshHierarchyViews(qc: QueryClient) {
  await Promise.all(HIERARCHY_VIEWS.map((key) => qc.invalidateQueries({ queryKey: [key] })));
}

export function HierarchyTab({
  canEditHeads = false,
  canEditReporting = false,
}: {
  canEditHeads?: boolean;
  canEditReporting?: boolean;
}) {
  const qc = useQueryClient();
  const employees = useEmployees();
  const departments = useQuery({
    queryKey: ["departments"],
    queryFn: () => db.listDepartments(),
  });
  const leads = useQuery({ queryKey: ["leads"], queryFn: () => db.listLeads() });
  const reassign = useCrmFn(reassignTeamManager, hostingerOps.reassignTeamManager);

  const headMutation = useMutation({
    mutationFn: (input: { departmentId: string; headId: string | null }) =>
      db.updateDepartment(input.departmentId, { head_id: input.headId }),
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: ["departments"] });
      const previous = qc.getQueryData<Department[]>(["departments"]);
      qc.setQueryData<Department[]>(["departments"], (current) =>
        current ? replaceDepartmentHead(current, input.departmentId, input.headId) : current,
      );
      return { previous };
    },
    onSuccess: () => toast.success("Team head updated"),
    onError: (error: Error, _input, context) => {
      if (context?.previous) qc.setQueryData(["departments"], context.previous);
      toast.error(error.message);
    },
    onSettled: async () => {
      await refreshHierarchyViews(qc);
    },
  });

  const reportingMutation = useMutation({
    mutationFn: (input: { userId: string; managerId: string | null }) =>
      reassign({ data: input }),
    onMutate: async (input) => {
      await Promise.all([
        qc.cancelQueries({ queryKey: ["employees"] }),
        qc.cancelQueries({ queryKey: ["team"] }),
      ]);
      const previousEmployees = qc.getQueryData<Employee[]>(["employees"]);
      const previousTeam = qc.getQueryData<Employee[]>(["team"]);
      for (const key of [["employees"], ["team"]] as const) {
        qc.setQueryData<Employee[]>(key, (current) =>
          current ? replaceEmployeeManager(current, input.userId, input.managerId) : current,
        );
      }
      return { previousEmployees, previousTeam };
    },
    onSuccess: () => toast.success("Reporting manager updated"),
    onError: (error: Error, _input, context) => {
      if (context?.previousEmployees) qc.setQueryData(["employees"], context.previousEmployees);
      if (context?.previousTeam) qc.setQueryData(["team"], context.previousTeam);
      toast.error(error.message);
    },
    onSettled: async () => {
      await refreshHierarchyViews(qc);
    },
  });

  const list = employees.data ?? [];
  const allLeads = leads.data ?? [];

  const kpisFor = (ids: string[]) => {
    const owned = allLeads.filter((l) => ids.includes(l.assigned_to));
    const won = owned.filter((l) => l.status === "qualified");
    const open = owned.filter((l) => !["qualified", "lost", "cancelled"].includes(l.status));
    const value = won.reduce((sum, l) => sum + toNumber(l.budget ?? 0), 0);
    return { leads: owned.length, open: open.length, won: won.length, value };
  };

  return (
    <div className="space-y-6">
      <HierarchyCheckCard departments={departments.data ?? []} employees={list} />
      <section className={card}>
        <h2 className="text-section">Organisation hierarchy</h2>
        <p className="text-muted-foreground mt-1 text-sm">
          Team → Team head → Job title → Employees. Each team has one appointed head; the
          groups below are job titles, not extra head appointments.
        </p>
        {canEditHeads || canEditReporting ? (
          <p className="text-muted-foreground mt-2 text-sm">
            Select a new head or reporting manager to save it. The previous assignment is
            replaced immediately.
          </p>
        ) : null}

        <div className="mt-6 space-y-8">
          {(departments.data ?? []).map((d) => {
            const members = list.filter((e) => e.department_id === d.id);
            // Only departments.head_id appoints the team head. A Head job title must
            // never resurrect a previous head after the appointment changes.
            const head = members.find((e) => e.id === d.head_id) ?? null;
            const reports = members.filter((m) => m.id !== head?.id);
            const active = members.filter((m) => m.is_active).length;
            const kpi = kpisFor(members.map((m) => m.id));
            const headOutsideTeam = d.head_id && !head ? list.find((e) => e.id === d.head_id) : null;

            const byDesignation = new Map<string, typeof reports>();
            for (const m of reports) {
              const key = m.designation || "No designation";
              byDesignation.set(key, [...(byDesignation.get(key) ?? []), m]);
            }

            return (
              <div key={d.id} className="hairline rounded-xl border p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-56">
                    <p className="font-display text-lg">{d.name}</p>
                    {canEditHeads ? (
                      <select
                        className={`${field} mt-2 max-w-xs`}
                        aria-label={`Team head for ${d.name}`}
                        value={d.head_id ?? ""}
                        disabled={headMutation.isPending}
                        onChange={(event) =>
                          headMutation.mutate({
                            departmentId: d.id,
                            headId: event.target.value || null,
                          })
                        }
                      >
                        <option value="">Not appointed</option>
                        {headOutsideTeam ? (
                          <option value={headOutsideTeam.id}>
                            {headOutsideTeam.full_name || headOutsideTeam.email} (outside team)
                          </option>
                        ) : null}
                        {members.filter((member) => member.is_active).map((member) => (
                          <option key={member.id} value={member.id}>
                            {member.full_name || member.email}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <p className="text-muted-foreground text-xs">
                        Team head: {head?.full_name || head?.email || "Not appointed"}
                      </p>
                    )}
                  </div>
                  <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-right text-xs sm:grid-cols-5">
                    <div>
                      <dt className="text-muted-foreground">Headcount</dt>
                      <dd className="font-semibold">{members.length}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Active</dt>
                      <dd className="font-semibold">{active}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Leads</dt>
                      <dd className="font-semibold">{kpi.leads}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Open</dt>
                      <dd className="font-semibold">{kpi.open}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Won value</dt>
                      <dd className="font-semibold">{inr(kpi.value)}</dd>
                    </div>
                  </dl>
                </div>

                <div className="mt-4 space-y-4 border-l pl-4">
                  {[...byDesignation.entries()].map(([title, people]) => (
                    <div key={title}>
                      <p className="text-muted-foreground text-[11px] tracking-[0.18em] uppercase">
                        {title} ({people.length})
                      </p>
                      <ul className="mt-1 space-y-2">
                        {people.map((m) => {
                          const k = kpisFor([m.id]);
                          const blocked = downlineOf(list, m.id);
                          const validManager = (manager: Employee) =>
                            d.name.trim().toLowerCase() !== "sales" ||
                            validSalesParent(
                              salesPosition({
                                title: m.designation,
                                is_head: m.id === d.head_id || m.roles.includes("sales_head"),
                              }),
                              salesPosition({
                                title: manager.designation,
                                is_head:
                                  manager.id === d.head_id || manager.roles.includes("sales_head"),
                              }),
                            );
                          const managers = members.filter(
                            (manager) =>
                              manager.id !== m.id &&
                              manager.is_active &&
                              !blocked.has(manager.id) &&
                              !manager.roles.includes("super_admin") &&
                              validManager(manager),
                          );
                          const currentManager = m.manager_id
                            ? list.find((manager) => manager.id === m.manager_id)
                            : null;
                          const currentOutsideOptions =
                            currentManager && !managers.some((manager) => manager.id === currentManager.id);

                          return (
                            <li key={m.id} className="text-sm">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span>
                                  {m.full_name || m.email}
                                  {!canEditReporting ? (
                                    <span className="text-muted-foreground">
                                      {" "}— reports to {nameOf(list, m.manager_id)}
                                    </span>
                                  ) : null}
                                </span>
                                <span className="text-muted-foreground text-xs">
                                  {k.open} open · {k.won} won · {inr(k.value)}
                                </span>
                              </div>
                              {canEditReporting ? (
                                <select
                                  className={`${field} mt-1 max-w-sm`}
                                  aria-label={`Reporting manager for ${m.full_name || m.email}`}
                                  value={m.manager_id ?? ""}
                                  disabled={reportingMutation.isPending}
                                  onChange={(event) =>
                                    reportingMutation.mutate({
                                      userId: m.id,
                                      managerId: event.target.value || null,
                                    })
                                  }
                                >
                                  <option value="">No reporting manager</option>
                                  {currentOutsideOptions ? (
                                    <option value={currentManager.id}>
                                      {currentManager.full_name || currentManager.email} (current)
                                    </option>
                                  ) : null}
                                  {managers.map((manager) => (
                                    <option key={manager.id} value={manager.id}>
                                      {manager.full_name || manager.email}
                                    </option>
                                  ))}
                                </select>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                  {reports.length === 0 ? (
                    <p className="text-muted-foreground text-sm">
                      No other employees in this team yet.
                    </p>
                  ) : null}
                </div>
              </div>
            );
          })}

          {departments.data?.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No teams yet — create them in Settings.
            </p>
          ) : null}
        </div>
      </section>
    </div>
  );
}
