import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db } from "@/lib/crm/db";
import { field, card } from "./shared";
import { isOneOf } from "@/lib/checked";
import { ROLE_VALUES } from "@/lib/crm/row-shapes";

export function DesignationTab({ admin }: { admin: boolean }) {
  const qc = useQueryClient();
  const departments = useQuery({
    queryKey: ["departments"],
    queryFn: () => db.listDepartments(),
  });
  const list = useQuery({
    queryKey: ["designations"],
    queryFn: () => db.listDesignations(),
  });
  const [title, setTitle] = useState("");
  const [level, setLevel] = useState("");
  const [dept, setDept] = useState("");
  const [isHead, setIsHead] = useState(false);
  const [reportsTo, setReportsTo] = useState("");
  const [defaultRole, setDefaultRole] = useState("sales_executive");
  const [editingId, setEditingId] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () => {
      const input = {
        title,
        level: level || null,
        department_id: dept || null,
        description: null,
        is_head: isHead,
        reports_to_designation_id: reportsTo || null,
        default_role: isOneOf(ROLE_VALUES, defaultRole) ? defaultRole : null,
      };
      return editingId ? db.updateDesignation(editingId, input) : db.createDesignation(input);
    },
    onSuccess: () => {
      toast.success(editingId ? "Designation updated" : "Designation added");
      setEditingId(null);
      setTitle("");
      setLevel("");
      void qc.invalidateQueries({ queryKey: ["designations"] });
      void qc.invalidateQueries({ queryKey: ["team"] });
      void qc.invalidateQueries({ queryKey: ["employees"] });
      void qc.invalidateQueries({ queryKey: ["me"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: (id: string) => db.deleteDesignation(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["designations"] }),
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <>
      {admin ? (
        <section className={card}>
          <h2 className="text-section">{editingId ? "Edit designation" : "Add designation"}</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div>
              <Label className="text-xs">Title</Label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Senior Interior Designer"
              />
            </div>
            <div>
              <Label className="text-xs">Level</Label>
              <Input
                value={level}
                onChange={(e) => setLevel(e.target.value)}
                placeholder="L3"
              />
            </div>
            <div>
              <Label className="text-xs">Team</Label>
              <select className={field} value={dept} onChange={(e) => setDept(e.target.value)}>
                <option value="">All teams</option>
                {(departments.data ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label className="text-xs">Position type</Label>
              <select
                className={field}
                value={isHead ? "head" : "member"}
                onChange={(e) => {
                  const head = e.target.value === "head";
                  setIsHead(head);
                  if (head) setReportsTo("");
                }}
              >
                <option value="member">Team member</option>
                <option value="head">Team head</option>
              </select>
            </div>
            <div>
              <Label className="text-xs">Reports to designation</Label>
              <select
                className={field}
                value={reportsTo}
                disabled={isHead}
                onChange={(e) => setReportsTo(e.target.value)}
              >
                <option value="">Team head (default)</option>
                {(list.data ?? [])
                  .filter((d) => !dept || d.department_id === dept)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <Label className="text-xs">Access role</Label>
              <select
                className={field}
                value={defaultRole}
                onChange={(e) => setDefaultRole(e.target.value)}
              >
                <option value="team_member">Team member (own data)</option>
                <option value="team_head">Team head (full downline)</option>
                <option value="sales_executive">Sales staff (own and reporting-team data)</option>
                <option value="sales_head">Sales head (team data)</option>
                <option value="hr_head">HR head (people ops)</option>
                <option value="hr_executive">HR executive</option>
                <option value="super_admin">Super admin</option>
              </select>
            </div>
          </div>
          <Button
            className="mt-4"
            disabled={!title || create.isPending}
            onClick={() => create.mutate()}
          >
            {editingId ? "Save designation" : "Add designation"}
          </Button>
          {editingId && <Button variant="ghost" className="ml-2 mt-4" onClick={() => { setEditingId(null); setTitle(""); setLevel(""); }}>Cancel</Button>}
        </section>
      ) : null}

      <section className={card}>
        <h2 className="text-section">Designations</h2>
        <div className="mt-4 space-y-2">
          {(list.data ?? []).map((d) => (
            <div
              key={d.id}
              className="hairline bg-secondary/25 hover:bg-secondary/55 transition-colors flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-sm"
            >
              <span className="font-medium">{d.title}</span>
              <span className="text-muted-foreground text-xs">
                {d.level || "—"} ·{" "}
                {departments.data?.find((x) => x.id === d.department_id)?.name || "All teams"}
              </span>
              {admin ? (
                <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" aria-label={`Edit ${d.title}`} onClick={() => {
                  setEditingId(d.id); setTitle(d.title); setLevel(d.level || "");
                  setDept(d.department_id || ""); setIsHead(d.is_head);
                  setReportsTo(d.reports_to_designation_id || ""); setDefaultRole(d.default_role || "sales_executive");
                }}><Pencil className="size-4" /></Button>
                <Button variant="ghost" size="sm" onClick={() => remove.mutate(d.id)}>
                  <Trash2 className="size-4" />
                </Button>
                </div>
              ) : null}
            </div>
          ))}
          {list.data?.length === 0 ? (
            <p className="text-muted-foreground text-sm">No designations yet.</p>
          ) : null}
        </div>
      </section>
    </>
  );
}

/* ---------------- Salary slips ---------------- */
