import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { setProjectEndDate } from "@/lib/payments.functions";
import {
  decideDateRequest,
  listDateRequests,
  requestDateChange,
  projectDatePermission,
} from "@/lib/project-dates.functions";

interface Props {
  projectId: string;
  /** Locked — the day the advance was received. */
  startDate: string | null;
  endDate: string | null;
  /** Designer / delivery team can set the completion date. */
  canManage: boolean;
  /** Customer portal: may approve / reject change requests. */
  isCustomer?: boolean;
  isExecution?: boolean;
}

const fmt = (d: string | null) =>
  d ? new Date(d).toLocaleDateString("en-IN", { dateStyle: "medium" }) : "—";

/** Start date is fixed at advance payment; completion date locks once set and
 *  can only change after the customer approves a request. */
export function ProjectDates({ projectId, startDate, endDate, canManage, isCustomer, isExecution }: Props) {
  const qc = useQueryClient();
  const save = useServerFn(setProjectEndDate);
  const listReq = useServerFn(listDateRequests);
  const requestFn = useServerFn(requestDateChange);
  const decideFn = useServerFn(decideDateRequest);
  const [value, setValue] = useState("");
  const [startValue, setStartValue] = useState(startDate ?? "");
  const permissionFn = useServerFn(projectDatePermission);
  const permission = useQuery({ queryKey: ["project-date-permission", projectId], queryFn: () => permissionFn({ data: { projectId } }), enabled: canManage });
  const allowed = canManage && Boolean(permission.data?.allowed);
  const [reason, setReason] = useState("");
  const [asking, setAsking] = useState(false);

  const reqQuery = useQuery({
    queryKey: ["date-requests", projectId],
    queryFn: () => listReq({ data: { projectId } }),
    enabled: canManage || Boolean(isCustomer),
  });
  const pending = (reqQuery.data ?? []).find((r) => r.status === "pending");

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["projects"] });
    void qc.invalidateQueries({ queryKey: ["date-requests", projectId] });
    void qc.invalidateQueries({ queryKey: ["portal"] });
  };

  const setMut = useMutation({
    mutationFn: () => save({ data: { projectId, endDate: value || null, ...(isExecution ? { startDate: startValue } : {}) } }),
    onSuccess: () => {
      refresh();
      toast.success("Completion date saved and locked.");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const reqMut = useMutation({
    mutationFn: () => requestFn({ data: { projectId, newDate: value, reason } }),
    onSuccess: () => {
      refresh();
      setAsking(false);
      setReason("");
      toast.success("Request sent to the customer.");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const decideMut = useMutation({
    mutationFn: (approve: boolean) => {
      if (!pending) throw new Error("No pending date request.");
      return decideFn({ data: { requestId: pending.id, approve } });
    },
    onSuccess: (_d, approve) => {
      refresh();
      toast.success(approve ? "New date approved." : "Request rejected.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="border-border mt-4 border-t pt-4">
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <p className="eyebrow">Start date{!isExecution || endDate ? " (locked)" : ""}</p>
          {isExecution && allowed && !endDate ? <Input aria-label="Execution start date" type="date" value={startValue} onChange={(e) => setStartValue(e.target.value)} className="mt-1 h-9 w-[10.5rem]" /> : <p className="mt-1 text-sm font-medium">{fmt(startDate)}</p>}
        </div>
        <div>
          <p className="eyebrow">Planned completion{endDate ? " (locked)" : ""}</p>
          {allowed && !endDate ? (
            <div className="mt-1 flex items-center gap-2">
              <Input
                type="date"
                value={value}
                min={isExecution ? startValue || undefined : startDate ?? undefined}
                onChange={(e) => setValue(e.target.value)}
                className="h-9 w-[10.5rem]"
              />
              <Button
                size="sm"
                variant="secondary"
                disabled={setMut.isPending || !value || (isExecution && !startValue)}
                onClick={() => {
                  if (confirm("This date will be locked after saving. Continue?")) setMut.mutate();
                }}
              >
                Save & lock
              </Button>
            </div>
          ) : (
            <p className="mt-1 text-sm font-medium">{fmt(endDate)}</p>
          )}
        </div>
        {allowed && endDate && !pending && !asking && (
          <Button size="sm" variant="outline" onClick={() => setAsking(true)}>
            Request date change
          </Button>
        )}
      </div>

      {allowed && asking && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Input
            type="date"
            value={value}
            min={startDate ?? undefined}
            onChange={(e) => setValue(e.target.value)}
            className="h-9 w-[10.5rem]"
          />
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason (customer ko dikhega)"
            className="h-9 w-64"
          />
          <Button
            size="sm"
            disabled={reqMut.isPending || !value || reason.trim().length < 3}
            onClick={() => reqMut.mutate()}
          >
            Send to customer
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
            Cancel
          </Button>
        </div>
      )}

      {pending && (
        <div className="border-border bg-muted/40 mt-3 rounded-md border p-3 text-sm">
          <p>
            {isCustomer ? "Team ne" : "Customer ke paas pending:"} completion date{" "}
            <b>{fmt(pending.old_date)}</b> se <b>{fmt(pending.new_date)}</b> karne ki request
            {isCustomer ? " bheji hai." : "."}
          </p>
          {pending.reason && (
            <p className="text-muted-foreground mt-1 text-xs">Reason: {pending.reason}</p>
          )}
          {isCustomer && (
            <div className="mt-2 flex gap-2">
              <Button size="sm" disabled={decideMut.isPending} onClick={() => decideMut.mutate(true)}>
                Approve
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={decideMut.isPending}
                onClick={() => decideMut.mutate(false)}
              >
                Reject
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
