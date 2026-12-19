import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db } from "@/lib/crm/db";
import { employeeRoleLabel } from "@/lib/crm/types";
import type { Department } from "@/lib/crm/types";
import { field } from "./shared";

export function TeamsTab() {
  const qc = useQueryClient();
  const departments = useQuery({
    queryKey: ["departments"],
    queryFn: () => db.listDepartments(),
  });
  const employees = useQuery({ queryKey: ["team"], queryFn: () => db.listEmployees() });
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  const depts = departments.data ?? [];
  const list = employees.data ?? [];
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["projects"] });
    void qc.invalidateQueries({ queryKey: ["social-team"] });
    return qc.invalidateQueries({ queryKey: ["departments"] });
  };

  const createMutation = useMutation({
    mutationFn: () =>
      db.createDepartment({
        name: name.trim(),
        description: description.trim() || null,
        head_id: null,
      }),
    onSuccess: () => {
      setName("");
      setDescription("");
      void invalidate();
      toast.success("Team created");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const updateMutation = useMutation({
    mutationFn: (v: { id: string; input: Partial<Department> }) =>
      db.updateDepartment(v.id, v.input),
    onSuccess: () => {
      void invalidate();
      toast.success("Team updated");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const moveMutation = useMutation({
    mutationFn: (v: { id: string; departmentId: string | null }) =>
      db.updateEmployee(v.id, { department_id: v.departmentId }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["team"] });
      toast.success("Team updated");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Super admins and customers sit outside the team structure, so they never
  // show up as "unassigned people" waiting for a team.
  const unassigned = list.filter(
    (e) =>
      !e.department_id &&
      !e.roles.includes("super_admin") &&
      !e.roles.includes("customer"),
  );

  const deleteMutation = useMutation({
    mutationFn: (id: string) => db.deleteDepartment(id),
    onSuccess: () => {
      void invalidate();
      toast.success("Team deleted");
    },
    onError: (e: Error) => toast.error(e.message),
  });


  return (
    <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
      <section className="panel h-fit p-6">
        <h2 className="text-section">Add team</h2>
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="teamName">Team name</Label>
            <Input
              id="teamName"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Designing team"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="teamDesc">Description</Label>
            <Input
              id="teamDesc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <Button type="submit" className="w-full" disabled={createMutation.isPending}>
            Create team
          </Button>
        </form>
      </section>

      <section className="space-y-4">
        <h2 className="text-section">Teams ({depts.length})</h2>

        {depts.map((d) => {
          const members = list.filter((e) => e.department_id === d.id);
          const head = list.find((e) => e.id === d.head_id) ?? null;
          return (
            <article key={d.id} className="panel p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-muted-foreground text-[11px] tracking-[0.18em] uppercase">
                    {members.length} {members.length === 1 ? "member" : "members"}
                  </p>
                  <h3 className="text-section">{d.name}</h3>
                  <p className="text-muted-foreground text-xs">
                    {d.description || "No description"}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    className={field}
                    aria-label={`Head of ${d.name}`}
                    value={d.head_id ?? ""}
                    onChange={(e) =>
                      updateMutation.mutate({
                        id: d.id,
                        input: { head_id: e.target.value || null },
                      })
                    }
                  >
                    <option value="">No head</option>
                    {list.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.full_name || emp.email}
                      </option>
                    ))}
                  </select>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Delete ${d.name}`}
                    onClick={() => {
                      if (confirm(`Delete team ${d.name}?`)) deleteMutation.mutate(d.id);
                    }}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </div>

              <div className="hairline bg-secondary/25 mt-4 rounded-lg border p-4">
                <p className="text-muted-foreground text-[11px] tracking-[0.18em] uppercase">
                  Team head
                </p>
                <p className="mt-1 text-sm font-medium">
                  {head ? head.full_name || head.email : "Not assigned yet"}
                </p>
                {head && (
                  <p className="text-muted-foreground text-xs">
                    {employeeRoleLabel(head.roles, head.designation) || "No role"}
                  </p>
                )}
              </div>

              {(() => {
                const byId = new Map(members.map((m) => [m.id, m]));
                const childrenOf = (id: string | null) =>
                  members.filter(
                    (m) => m.id !== id && (m.manager_id ?? null) === id,
                  );
                const placed = new Set<string>();
                const row = (
                  m: (typeof members)[number],
                  managerName?: string | null,
                ) => (
                  <div
                    className="hairline hover:bg-secondary/40 flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 transition-colors"
                  >
                    <div>
                      <p className="text-sm font-medium">
                        {m.full_name || m.email}
                        {m.id === d.head_id && (
                          <span className="bg-primary/12 text-primary ml-2 rounded-full px-2 py-0.5 text-[10px] tracking-wide uppercase">
                            Head
                          </span>
                        )}
                        {managerName && (
                          <span className="text-muted-foreground ml-2 text-[10px] tracking-wide uppercase">
                            reports to {managerName}
                          </span>
                        )}
                      </p>
                      <p className="text-muted-foreground text-xs">
                        {employeeRoleLabel(m.roles, m.designation) || "No role"}
                        {m.designation ? ` · ${m.designation}` : ""}
                      </p>
                    </div>
                    <select
                      className={field}
                      aria-label={`Move ${m.full_name || m.email}`}
                      value={m.department_id ?? ""}
                      onChange={(e) =>
                        moveMutation.mutate({
                          id: m.id,
                          departmentId: e.target.value || null,
                        })
                      }
                    >
                      <option value="">No team</option>
                      {depts.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                );

                const branch = (
                  m: (typeof members)[number],
                  managerName: string | null,
                  depth: number,
                ): React.ReactNode => {
                  if (placed.has(m.id) || depth > 6) return null;
                  placed.add(m.id);
                  const kids = childrenOf(m.id);
                  return (
                    <div key={m.id} className="space-y-2">
                      {row(m, managerName)}
                      {kids.length > 0 && (
                        <div className="border-border/70 ml-4 space-y-2 border-l pl-4">
                          <p className="text-muted-foreground text-[11px] tracking-[0.18em] uppercase">
                            Under {m.full_name || m.email} ({kids.length})
                          </p>
                          {kids.map((k) =>
                            branch(k, m.full_name || m.email, depth + 1),
                          )}
                        </div>
                      )}
                    </div>
                  );
                };

                const tree: React.ReactNode[] = [];
                if (head && members.some((m) => m.id === head.id)) {
                  tree.push(branch(head, null, 0));
                }
                const orphans = members.filter((m) => {
                  if (placed.has(m.id)) return false;
                  const mgr = m.manager_id ? byId.get(m.manager_id) : null;
                  return !mgr;
                });
                orphans.forEach((m) => tree.push(branch(m, null, 0)));
                const leftovers = members.filter((m) => !placed.has(m.id));
                leftovers.forEach((m) =>
                  tree.push(
                    branch(
                      m,
                      m.manager_id
                        ? byId.get(m.manager_id)?.full_name ||
                            byId.get(m.manager_id)?.email ||
                            null
                        : null,
                      0,
                    ),
                  ),
                );

                return (
                  <div className="mt-4 space-y-2">
                    <p className="text-muted-foreground text-[11px] tracking-[0.18em] uppercase">
                      Hierarchy
                    </p>
                    {members.length === 0 && (
                      <p className="text-muted-foreground text-sm">
                        No one in this team yet — assign people below.
                      </p>
                    )}
                    {tree}
                  </div>
                );
              })()}


            </article>
          );
        })}

        {!depts.length && (
          <p className="panel text-muted-foreground p-6 text-sm">No teams yet.</p>
        )}

        {unassigned.length > 0 && (
          <article className="panel p-6">
            <h3 className="text-section">
              Unassigned people ({unassigned.length})
            </h3>
            <div className="mt-3 space-y-2">
              {unassigned.map((m) => (
                <div
                  key={m.id}
                  className="hairline flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
                >
                  <div>
                    <p className="text-sm font-medium">{m.full_name || m.email}</p>
                    <p className="text-muted-foreground text-xs">
                      {employeeRoleLabel(m.roles, m.designation) || "No role"}
                    </p>
                  </div>
                  <select
                    className={field}
                    aria-label={`Assign ${m.full_name || m.email}`}
                    value=""
                    onChange={(e) =>
                      moveMutation.mutate({
                        id: m.id,
                        departmentId: e.target.value || null,
                      })
                    }
                  >
                    <option value="">Assign to team…</option>
                    {depts.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </article>
        )}
      </section>
    </div>
  );
}
