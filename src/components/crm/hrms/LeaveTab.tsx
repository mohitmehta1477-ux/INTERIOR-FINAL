import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db } from "@/lib/crm/db";
import {
  LEAVE_TYPES,
  leaveTypeLabel,
  type LeaveType,
} from "@/lib/crm/hrms";
import { field, card, useEmployees, nameOf } from "./shared";
import { todayIso } from "@/hooks/use-today";
import { oneOf } from "@/lib/checked";
import { LEAVE_TYPE_VALUES } from "@/lib/crm/row-shapes";

export function LeaveTab({ manage, meId }: { manage: boolean; meId: string }) {
  const qc = useQueryClient();
  const employees = useEmployees();
  const leaves = useQuery({ queryKey: ["leaves"], queryFn: () => db.listLeaves() });
  const [type, setType] = useState<LeaveType>("casual");
  const [start, setStart] = useState(todayIso);
  const [end, setEnd] = useState(todayIso);
  const [reason, setReason] = useState("");

  const apply = useMutation({
    mutationFn: () =>
      db.applyLeave({
        leave_type: type,
        start_date: start,
        end_date: end,
        reason: reason || null,
      }),
    onSuccess: () => {
      toast.success("Leave applied");
      setReason("");
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === "leaves" || q.queryKey[0] === "attendance" });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const decide = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "approved" | "rejected" }) =>
      db.decideLeave(id, status, null),
    onSuccess: () => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === "leaves" || q.queryKey[0] === "attendance" }),
    onError: (e: Error) => toast.error(e.message),
  });

  const cancel = useMutation({
    mutationFn: (id: string) => db.cancelLeave(id),
    onSuccess: () => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === "leaves" || q.queryKey[0] === "attendance" }),
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <>
      <section className={card}>
        <h2 className="text-section">Apply for leave</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Label className="text-xs">Type</Label>
            <select
              className={field}
              value={type}
              onChange={(e) => setType(oneOf(LEAVE_TYPE_VALUES, e.target.value, type))}
            >
              {LEAVE_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label className="text-xs">From</Label>
            <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div>
            <Label className="text-xs">To</Label>
            <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
          <div>
            <Label className="text-xs">Reason</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        </div>
        <Button className="mt-4" disabled={apply.isPending} onClick={() => apply.mutate()}>
          Submit request
        </Button>
      </section>

      <section className={card}>
        <h2 className="text-section">Leave requests</h2>
        <div className="mt-4 space-y-2">
          {(leaves.data ?? []).map((l) => (
            <div
              key={l.id}
              className="hairline bg-secondary/25 hover:bg-secondary/55 transition-colors flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-sm"
            >
              <span className="font-medium">{nameOf(employees.data, l.user_id)}</span>
              <span>{leaveTypeLabel(l.leave_type)}</span>
              <span className="text-muted-foreground">
                {l.start_date} → {l.end_date}
              </span>
              <span className="text-muted-foreground text-xs">{l.reason || "—"}</span>
              <span className="font-medium capitalize">{l.status}</span>
              <div className="flex gap-2">
                {manage && l.status === "pending" && l.user_id !== meId ? (
                  <>
                    <Button
                      size="sm"
                      onClick={() => decide.mutate({ id: l.id, status: "approved" })}
                    >
                      Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => decide.mutate({ id: l.id, status: "rejected" })}
                    >
                      Reject
                    </Button>
                  </>
                ) : null}
                {l.user_id === meId && l.status === "pending" ? (
                  <Button size="sm" variant="ghost" onClick={() => cancel.mutate(l.id)}>
                    Cancel
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
          {leaves.data?.length === 0 ? (
            <p className="text-muted-foreground text-sm">No leave requests yet.</p>
          ) : null}
        </div>
      </section>
    </>
  );
}

/* ---------------- Performance ---------------- */
