import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isHostingerBackend } from "@/lib/crm/backend";
import { listHostingerEmployeeContacts } from "@/lib/crm/adapter.hostinger";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db } from "@/lib/crm/db";
import { employeeRoleLabel } from "@/lib/crm/types";
import { salesPosition } from "@/lib/crm/sales-position.mjs";
import { employeeContactSchema } from "@/lib/crm/employee-contact";
import { supabase } from "@/integrations/supabase/client";
import { field } from "./shared";
import { SocialTeamSetup } from "@/components/crm/social/TeamSetup";

export function UsersTab({
  scope,
  canCreate,
}: {
  scope: string | null;
  canCreate: boolean;
}) {
  const qc = useQueryClient();
  const employees = useQuery({ queryKey: ["team"], queryFn: () => db.listEmployees() });
  const personalContacts = useQuery({
    queryKey: ["employee-personal-contacts"],
    enabled: canCreate,
    queryFn: async () => {
      if (isHostingerBackend) return (await listHostingerEmployeeContacts()).map((e) => ({ user_id: e.id, personal_phone: e.personalPhone }));
      const { data, error } = await supabase.from("employee_personal_contacts").select("user_id, personal_phone");
      if (error) throw new Error(error.message);
      return data;
    },
  });
  const departments = useQuery({
    queryKey: ["departments"],
    queryFn: () => db.listDepartments(),
  });
  const designations = useQuery({
    queryKey: ["designations"],
    queryFn: () => db.listDesignations(),
  });

  const blank = {
    email: "",
    password: "",
    fullName: "",
    departmentId: scope ?? "",
    designationId: "",
    employeeCode: "",
    phone: "",
    personalPhone: "",
  };
  const [form, setForm] = useState(blank);
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");

  const all = employees.data ?? [];
  const list = scope ? all.filter((e) => e.department_id === scope) : all;
  const depts = scope
    ? (departments.data ?? []).filter((d) => d.id === scope)
    : (departments.data ?? []);
  const desigs = designations.data ?? [];
  const teamDesigs = form.departmentId
    ? desigs.filter((d) => d.department_id === form.departmentId || !d.department_id)
    : desigs;
  const selectedDesig = desigs.find((d) => d.id === form.designationId);

  /** Preview of the reporting head the system will assign. */
  const previewHead = (() => {
    if (!selectedDesig) return "Team head (if any)";
    if (selectedDesig.is_head) return "Nobody — this position leads the team";
    const selectedTeam = depts.find((d) => d.id === form.departmentId);
    if (selectedTeam?.name.trim().toLowerCase() === "sales") {
      const position = salesPosition({ title: selectedDesig.title, is_head: selectedDesig.is_head, default_role: selectedDesig.default_role });
      if (position === "manager") {
        return list.find((e) => e.id === selectedTeam.head_id)?.full_name || "Sales Head (once appointed)";
      }
      const managers = list.filter((e) => e.is_active && e.department_id === selectedTeam.id && salesPosition({ title: e.designation }) === "manager");
      return managers.length === 1 ? managers[0]?.full_name || "Sales Manager" : managers.length > 1 ? "Choose a Sales Manager in My team after creation" : "Waiting for a Sales Manager";
    }
    const parentId = selectedDesig.reports_to_designation_id;
    const head = parentId
      ? list.find(
          (e) =>
            e.designation_id === parentId &&
            e.is_active &&
            (!form.departmentId || e.department_id === form.departmentId),
        )
      : list.find((e) => e.id === depts.find((d) => d.id === form.departmentId)?.head_id);
    return head?.full_name || head?.email || "Team head (once appointed)";
  })();

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["team"] });
    void qc.invalidateQueries({ queryKey: ["employees"] });
    void qc.invalidateQueries({ queryKey: ["departments"] });
    void qc.invalidateQueries({ queryKey: ["employee-personal-contacts"] });
    // The Social Media team card on this screen counts its people and Head.
    void qc.invalidateQueries({ queryKey: ["social-team"] });
  };

  const createMutation = useMutation({
    mutationFn: () =>
      db.createEmployee({
        email: form.email.trim(),
        password: form.password,
        fullName: form.fullName.trim(),
        departmentId: form.departmentId || null,
        designationId: form.designationId || null,
        employeeCode: form.employeeCode || null,
        phone: form.phone,
        personalPhone: form.personalPhone,
      }),
    onSuccess: () => {
      setForm(blank);
      invalidate();
      toast.success("Employee login created — reporting head assigned automatically");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const assignMutation = useMutation({
    mutationFn: (v: { userId: string; departmentId: string | null; designationId: string | null }) =>
      db.assignPosition(v),
    onSuccess: () => {
      invalidate();
      toast.success("Position updated — hierarchy recalculated");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => db.deleteEmployee(id),
    onSuccess: () => {
      invalidate();
      toast.success("Employee removed");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const passwordMutation = useMutation({
    mutationFn: (v: { id: string; password: string }) =>
      db.setEmployeePassword(v.id, v.password),
    onSuccess: () => {
      setResetFor(null);
      setNewPassword("");
      toast.success("Password updated");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className={canCreate ? "grid gap-6 lg:grid-cols-[360px_1fr]" : "grid gap-6"}>
      {canCreate ? (
      <div className="grid h-fit gap-6">
      {isHostingerBackend && !scope ? <SocialTeamSetup enabled /> : null}
      <section className="panel h-fit p-6">
        <h2 className="text-section">Add employee</h2>
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const contacts = employeeContactSchema.safeParse(form);
            if (!contacts.success) {
              toast.error(contacts.error.issues[0]?.message ?? "Both phone numbers are required");
              return;
            }
            createMutation.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="fullName">Full name</Label>
            <Input
              id="fullName"
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email">Login email</Label>
            <Input
              id="email"
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">Temporary password</Label>
            <Input
              id="password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              minLength={6}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="dept">Team</Label>
            <select
              id="dept"
              className={field}
              value={form.departmentId}
              onChange={(e) =>
                setForm({ ...form, departmentId: e.target.value, designationId: "" })
              }
              required
            >
              <option value="">Select team</option>
              {depts.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="designation">Designation</Label>
            <select
              id="designation"
              className={field}
              value={form.designationId}
              onChange={(e) => setForm({ ...form, designationId: e.target.value })}
              required
            >
              <option value="">Select designation</option>
              {teamDesigs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
            <p className="text-muted-foreground text-xs">
              Reporting head (assigned automatically): <strong>{previewHead}</strong>
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="code">Employee code</Label>
              <Input
                id="code"
                value={form.employeeCode}
                onChange={(e) => setForm({ ...form, employeeCode: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="phone">Professional number *</Label>
              <Input
                id="phone"
                type="tel"
                required
                inputMode="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="personalPhone">Personal number *</Label>
            <Input
              id="personalPhone"
              type="tel"
              required
              inputMode="tel"
              value={form.personalPhone}
              onChange={(e) => setForm({ ...form, personalPhone: e.target.value })}
            />
          </div>
          <Button type="submit" className="w-full" disabled={createMutation.isPending}>
            {createMutation.isPending ? "Creating…" : "Create login"}
          </Button>
        </form>
      </section>
      </div>
      ) : null}

      <section className="panel p-6">
        <h2 className="text-section">Employees ({list.length})</h2>
        {!canCreate ? (
          <p className="text-muted-foreground mt-1 text-xs">
            Read-only — only the HR desk can add, edit or remove employee logins.
          </p>
        ) : null}
        <div className="mt-4 space-y-3">
          {list.map((emp) => (
            <div key={emp.id} className="hairline bg-secondary/25 hover:bg-secondary/55 rounded-lg border p-4 transition-colors">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium">{emp.full_name || "Unnamed"}</p>
                  <p className="text-muted-foreground text-xs">
                    {emp.email ?? "—"} ·{" "}
                    {employeeRoleLabel(emp.roles, emp.designation) || "No role"}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {depts.find((d) => d.id === emp.department_id)?.name ?? "No team"}
                    {emp.designation ? ` · ${emp.designation}` : ""}
                    {emp.is_active ? "" : " · Inactive"}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    Reports to{" "}
                    {list.find((x) => x.id === emp.manager_id)?.full_name ?? "— (top of team)"}
                  </p>
                  <p className="text-muted-foreground mt-1 text-xs">
                    Professional number: {emp.phone || "—"}
                  </p>
                  {canCreate ? (
                    <p className="text-muted-foreground text-xs">
                      Personal number: {personalContacts.data?.find((contact) => contact.user_id === emp.id)?.personal_phone || "—"}
                    </p>
                  ) : null}
                  {canCreate ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <select
                      className="border-border bg-card h-8 rounded-md border px-2 text-xs"
                      value={emp.department_id ?? ""}
                      onChange={(e) =>
                        assignMutation.mutate({
                          userId: emp.id,
                          departmentId: e.target.value || null,
                          designationId: null,
                        })
                      }
                    >
                      <option value="">No team</option>
                      {depts.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                    <select
                      className="border-border bg-card h-8 rounded-md border px-2 text-xs"
                      value={emp.designation_id ?? ""}
                      onChange={(e) =>
                        assignMutation.mutate({
                          userId: emp.id,
                          departmentId: emp.department_id,
                          designationId: e.target.value || null,
                        })
                      }
                    >
                      <option value="">No designation</option>
                      {desigs
                        .filter(
                          (d) => !emp.department_id || d.department_id === emp.department_id || !d.department_id,
                        )
                        .map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.title}
                          </option>
                        ))}
                    </select>
                  </div>
                  ) : null}
                </div>
                {canCreate ? (
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setResetFor(resetFor === emp.id ? null : emp.id);
                      setNewPassword("");
                    }}
                  >
                    Reset password
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      if (confirm(`Delete ${emp.full_name || emp.email}? This cannot be undone.`))
                        deleteMutation.mutate(emp.id);
                    }}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
                ) : null}
              </div>
              {canCreate && resetFor === emp.id && (
                <form
                  className="mt-3 flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    passwordMutation.mutate({ id: emp.id, password: newPassword });
                  }}
                >
                  <Input
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password"
                    minLength={6}
                    required
                  />
                  <Button type="submit" size="sm" disabled={passwordMutation.isPending}>
                    Save
                  </Button>
                </form>
              )}
            </div>
          ))}
          {!list.length && (
            <p className="text-muted-foreground text-sm">No employees yet.</p>
          )}
        </div>
      </section>
    </div>
  );
}
