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
  addProjectMember,
  canManageProject,
  listProjectMembers,
  removeProjectMember,
} from "@/lib/projects.functions";

/** Multiple people can work on one project — only they (and their heads) see it. */
export function ProjectMembers({
  projectId,
  canManage,
}: {
  projectId: string;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const checkPermission = useServerFn(canManageProject);
  const list = useServerFn(listProjectMembers);
  const add = useServerFn(addProjectMember);
  const remove = useServerFn(removeProjectMember);

  const [person, setPerson] = useState("");
  const [roleNote, setRoleNote] = useState("");

  const membersQuery = useQuery({
    queryKey: ["project-members", projectId],
    queryFn: () => list({ data: { projectId } }),
  });
  const teamQuery = useQuery({ queryKey: ["team"], queryFn: () => db.listEmployees() });

  const members = membersQuery.data ?? [];
  const staff = (teamQuery.data ?? []).filter(
    (t) => t.is_active && !members.some((m) => m.user_id === t.id),
  );
  const personOf = (id: string) => (teamQuery.data ?? []).find((t) => t.id === id);

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["project-members", projectId] });
    void qc.invalidateQueries({ queryKey: ["project-updates", projectId] });
  };

  const addMutation = useMutation({
    mutationFn: () =>
      add({ data: { projectId, userId: person, roleNote: roleNote.trim() || null } }),
    onSuccess: () => {
      setPerson("");
      setRoleNote("");
      toast.success("Added to the project team — customer informed by email.");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeMutation = useMutation({
    mutationFn: (memberId: string) => remove({ data: { memberId } }),
    onSuccess: () => {
      toast.success("Removed from the project team.");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const permissionQuery = useQuery({
    queryKey: ["project-can-manage", projectId],
    queryFn: () => checkPermission({ data: { projectId } }),
  });
  const allowed = canManage && (permissionQuery.data?.canManage ?? false);

  return (
    <div className="border-border mt-4 border-t pt-4">
      <p className="eyebrow">Project team</p>

      {members.length === 0 ? (
        <p className="text-muted-foreground mt-1 text-sm">
          Only the assigned owner is on this project so far.
        </p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {members.map((m) => {
            const p = personOf(m.user_id);
            return (
              <li key={m.id} className="flex items-center justify-between gap-3 text-sm">
                <span>
                  {p?.full_name || "Team member"}
                  <span className="text-muted-foreground">
                    {m.role_note ? ` · ${m.role_note}` : ""}
                    {p?.phone ? ` · ${p.phone}` : ""}
                  </span>
                </span>
                {allowed && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => removeMutation.mutate(m.id)}
                    disabled={removeMutation.isPending}
                  >
                    Remove
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {allowed && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Select value={person} onValueChange={setPerson}>
            <SelectTrigger className="w-52">
              <SelectValue placeholder="Add a person" />
            </SelectTrigger>
            <SelectContent>
              {staff.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.full_name || t.email || "Unnamed"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            value={roleNote}
            onChange={(e) => setRoleNote(e.target.value)}
            placeholder="Role on this project (optional)"
            className="w-56"
          />
          <Button
            size="sm"
            variant="secondary"
            onClick={() => addMutation.mutate()}
            disabled={!person || addMutation.isPending}
          >
            {addMutation.isPending ? "Adding…" : "Add to team"}
          </Button>
        </div>
      )}
    </div>
  );
}
