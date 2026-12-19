import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { db } from "@/lib/crm/db";
import {
  assignProject,
  canManageProject,
  listHandoverTargets,
  listProjectAssignments,
} from "@/lib/projects.functions";

const NONE = "none";

/** Hand a project over to another team / person, with a full handover trail. */
export function ProjectAssign({
  projectId,
  departmentId,
  ownerId,
  canManage,
}: {
  projectId: string;
  departmentId: string | null;
  ownerId: string | null;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const checkPermission = useServerFn(canManageProject);
  const assign = useServerFn(assignProject);
  const listHistory = useServerFn(listProjectAssignments);
  const listTargets = useServerFn(listHandoverTargets);

  const [deptPick, setDept] = useState(departmentId ?? NONE);
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("");

  const teamQuery = useQuery({ queryKey: ["team"], queryFn: () => db.listEmployees() });
  const deptQuery = useQuery({
    queryKey: ["departments"],
    queryFn: () => db.listDepartments(),
  });
  const historyQuery = useQuery({
    queryKey: ["project-assignments", projectId],
    queryFn: () => listHistory({ data: { projectId } }),
  });

  const targetsQuery = useQuery({
    queryKey: ["handover-targets", projectId],
    queryFn: () => listTargets({ data: { projectId } }),
  });

  const departments = targetsQuery.data?.departments ?? [];
  const dept =
    deptPick !== NONE && departments.some((d) => d.id === deptPick)
      ? deptPick
      : (departments[0]?.id ?? NONE);
  const people =
    dept === NONE ? [] : (departments.find((d) => d.id === dept)?.people ?? []);

  const nameOf = (id: string | null) =>
    (teamQuery.data ?? []).find((t) => t.id === id)?.full_name || "Unassigned";
  const teamOf = (id: string | null) =>
    (deptQuery.data ?? []).find((d) => d.id === id)?.name || "No team";

  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const mutation = useMutation({
    mutationFn: () => {
      if (dept === NONE) throw new Error("Choose a team.");
      if (picked.length === 0) throw new Error("Select at least one person.");
      return assign({
        data: {
          projectId,
          departmentId: dept,
          ownerId: picked[0],
          extraMemberIds: picked.slice(1),
          note: note.trim() || null,
        },
      });
    },
    onSuccess: () => {
      setNote("");
      setPicked([]);
      toast.success("Project handed over.");
      void qc.invalidateQueries({ queryKey: ["projects"] });
      void qc.invalidateQueries({ queryKey: ["project-assignments", projectId] });
      void qc.invalidateQueries({ queryKey: ["project-updates", projectId] });
      void qc.invalidateQueries({ queryKey: ["project-members", projectId] });
      void qc.invalidateQueries({ queryKey: ["project-date-permission", projectId] });
      void qc.invalidateQueries({ queryKey: ["portal"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const permissionQuery = useQuery({
    queryKey: ["project-can-manage", projectId],
    queryFn: () => checkPermission({ data: { projectId } }),
  });
  const allowed = canManage && (permissionQuery.data?.canHandover ?? false);

  return (
    <div className="border-border mt-4 border-t pt-4">
      <p className="eyebrow">Assignment</p>
      <p className="text-muted-foreground mt-1 text-sm">
        Currently with {teamOf(departmentId)} · {nameOf(ownerId)}
      </p>

      {allowed && (
        <div className="mt-3 space-y-3">
          <Select
            value={dept}
            onValueChange={(v) => {
              setDept(v);
              setPicked([]);
            }}
          >
            <SelectTrigger className="w-56">
              <SelectValue placeholder="Team" />
            </SelectTrigger>
            <SelectContent>
              {departments.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="flex flex-wrap gap-2">
            {people.length === 0 && (
              <p className="text-muted-foreground text-xs">Is team me koi person nahi mila.</p>
            )}
            {people.map((p: { id: string; name: string; isHead: boolean }) => (
              <label
                key={p.id}
                className="border-border flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm"
              >
                <input
                  type="checkbox"
                  checked={picked.includes(p.id)}
                  onChange={() => toggle(p.id)}
                />
                {p.name}
                {p.isHead ? " (Head)" : ""}
                {picked[0] === p.id && (
                  <span className="text-muted-foreground text-xs">· owner</span>
                )}
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Handover note (optional)"
              className="w-64"
            />
            <Button
              size="sm"
              onClick={() => mutation.mutate()}
              disabled={mutation.isPending || picked.length === 0}
            >
              {mutation.isPending ? "Assigning…" : "Hand over"}
            </Button>
          </div>
        </div>
      )}

      {(historyQuery.data ?? []).length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {(historyQuery.data ?? []).map((h) => (
            <li key={h.id} className="text-muted-foreground text-xs">
              {new Date(h.created_at).toLocaleString("en-IN", {
                dateStyle: "medium",
                timeStyle: "short",
              })}{" "}
              · {h.actor_id ? nameOf(h.actor_id) : "System"} moved it from{" "}
              {teamOf(h.from_department_id)} · {nameOf(h.from_owner_id)} to{" "}
              {teamOf(h.to_department_id)} · {nameOf(h.to_owner_id)}
              {h.note ? ` — ${h.note}` : ""}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
