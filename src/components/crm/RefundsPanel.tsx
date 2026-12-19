import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { db } from "@/lib/crm/db";
import type { RefundStatus } from "@/lib/crm/extras";
import { toNumber } from "@/lib/checked";

const inr = (n: number) =>
  "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n || 0);

/** Refund / cancellation requests — anyone can raise, finance lead decides. */
export function RefundsPanel({ canDecide }: { canDecide: boolean }) {
  const qc = useQueryClient();
  const refunds = useQuery({
    queryKey: ["refund-requests"],
    queryFn: () => db.listRefundRequests(),
  });
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => db.listProjects() });

  const [projectId, setProjectId] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});

  const invalidate = () => qc.invalidateQueries({ queryKey: ["refund-requests"] });

  const create = useMutation({
    mutationFn: () =>
      db.createRefundRequest({
        project_id: projectId || null,
        payment_request_id: null,
        amount: Number(amount),
        reason: reason.trim() || null,
      }),
    onSuccess: () => {
      toast.success("Refund request raised");
      setAmount("");
      setReason("");
      void invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const decide = useMutation({
    mutationFn: (v: { id: string; status: RefundStatus }) =>
      db.decideRefundRequest(v.id, v.status, notes[v.id]?.trim() || null),
    onSuccess: () => {
      toast.success("Refund updated");
      void invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const projectName = (id: string | null) =>
    (projects.data ?? []).find((p) => p.id === id)?.name ?? "—";

  return (
    <div className="mt-10 space-y-6">
      <section className="panel p-6">
        <h2 className="text-section">Raise a refund / cancellation</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div>
            <Label className="text-xs">Project</Label>
            <select
              className="hairline bg-card h-11 w-full rounded-lg border px-3 text-sm"
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              <option value="">Select project</option>
              {(projects.data ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label className="text-xs">Amount</Label>
            <Input
              type="number"
              min="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <div>
            <Label className="text-xs">Reason</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        </div>
        <Button
          className="mt-4"
          disabled={!amount || Number(amount) <= 0 || create.isPending}
          onClick={() => create.mutate()}
        >
          Raise request
        </Button>
      </section>

      <section className="panel p-6">
        <h2 className="text-section">Refund requests</h2>
        <div className="mt-4 space-y-3">
          {(refunds.data ?? []).map((r) => (
            <div key={r.id} className="hairline rounded-lg border px-3.5 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="font-medium">{projectName(r.project_id)}</span>
                <span>{inr(toNumber(r.amount))}</span>
                <span className="text-muted-foreground text-xs">{r.reason || "—"}</span>
                <span className="pill pill-active capitalize">{r.status}</span>
              </div>
              {canDecide && r.status === "pending" ? (
                <div className="mt-3 space-y-2">
                  <Textarea
                    rows={2}
                    placeholder="Decision note / reference"
                    value={notes[r.id] ?? ""}
                    onChange={(e) =>
                      setNotes((p) => ({ ...p, [r.id]: e.target.value }))
                    }
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      onClick={() => decide.mutate({ id: r.id, status: "approved" })}
                    >
                      Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => decide.mutate({ id: r.id, status: "processed" })}
                    >
                      Mark processed
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => decide.mutate({ id: r.id, status: "rejected" })}
                    >
                      Reject
                    </Button>
                  </div>
                </div>
              ) : null}
              {canDecide && r.status === "approved" ? (
                <Button
                  className="mt-3"
                  size="sm"
                  onClick={() => decide.mutate({ id: r.id, status: "processed" })}
                >
                  Mark processed
                </Button>
              ) : null}
              {r.decision_note ? (
                <p className="text-muted-foreground mt-2 text-xs">
                  Note: {r.decision_note}
                </p>
              ) : null}
            </div>
          ))}
          {refunds.data?.length === 0 ? (
            <p className="text-muted-foreground text-sm">No refund requests yet.</p>
          ) : null}
        </div>
      </section>
    </div>
  );
}
