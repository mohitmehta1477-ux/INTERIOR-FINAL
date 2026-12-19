import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionTitle } from "@/components/crm/PageHeader";
import {
  decideDiscountApproval,
  listDiscountApprovals,
} from "@/lib/discounts.functions";

/** Head-side inbox for discount approval requests raised by the team. */
export function DiscountApprovals() {
  const qc = useQueryClient();
  const list = useServerFn(listDiscountApprovals);
  const decide = useServerFn(decideDiscountApproval);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const query = useQuery({
    queryKey: ["discount-approvals"],
    queryFn: () => list(),
  });

  const mutation = useMutation({
    mutationFn: (input: { id: string; decision: "approve" | "reject" }) =>
      decide({
        data: {
          id: input.id,
          decision: input.decision,
          note: notes[input.id] || null,
        },
      }),
    onSuccess: (res) => {
      toast.success(res.status === "approved" ? "Discount approved" : "Request rejected");
      void qc.invalidateQueries({ queryKey: ["discount-approvals"] });
      void qc.invalidateQueries({ queryKey: ["notifications"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const rows = query.data ?? [];
  const pending = rows.filter((r) => r.status === "pending" && !r.isMine);
  const mine = rows.filter((r) => r.isMine).slice(0, 5);

  if (pending.length === 0 && mine.length === 0) return null;

  return (
    <section className="mt-10 space-y-3">
      <SectionTitle>Discount & GST approvals</SectionTitle>

      {pending.map((r) => (
        <article key={r.id} className="panel-interactive space-y-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold">
                {r.kind === "gst_waiver" ? "Remove GST" : `${r.percent}%`} on {r.leadName}
              </h3>
              <p className="text-muted-foreground mt-0.5 text-xs">
                Requested by {r.requestedBy} ·{" "}
                {new Date(r.createdAt).toLocaleDateString("en-IN")}
              </p>
            </div>
            <span className="bg-amber-500/15 text-amber-600 rounded-full px-3 py-1 text-[0.7rem] font-semibold">
              Pending
            </span>
          </div>
          {r.reason && (
            <p className="bg-secondary/45 rounded-lg px-3 py-2 text-sm">{r.reason}</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="min-w-[200px] flex-1"
              placeholder="Note for the executive (optional)"
              value={notes[r.id] ?? ""}
              onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))}
            />
            <Button
              size="sm"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate({ id: r.id, decision: "approve" })}
            >
              {r.kind === "gst_waiver" ? "Approve & send to customer" : `Approve ${r.percent}%`}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate({ id: r.id, decision: "reject" })}
            >
              Reject
            </Button>
          </div>
        </article>
      ))}

      {mine.length > 0 && (
        <div className="border-border rounded-xl border p-4">
          <p className="eyebrow">My requests</p>
          <ul className="mt-2 space-y-1.5 text-sm">
            {mine.map((r) => (
              <li key={r.id} className="flex flex-wrap justify-between gap-2">
                <span>
                  {r.kind === "gst_waiver" ? "Remove GST" : `${r.percent}%`} — {r.leadName}
                </span>
                <span
                  className={
                    r.status === "approved"
                      ? "text-emerald-600"
                      : r.status === "rejected"
                        ? "text-destructive"
                        : "text-muted-foreground"
                  }
                >
                  {r.status}
                  {r.decisionNote ? ` · ${r.decisionNote}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
