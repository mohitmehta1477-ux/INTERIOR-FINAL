import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { lazy, Suspense, useState } from "react";
import { toast } from "sonner";

import type { ExecInitial, ExecValues } from "@/components/crm/ExecutionQuotationDialog";
import { toNumber } from "@/lib/checked";

const ExecutionQuotationDialog = lazy(() =>
  import("@/components/crm/ExecutionQuotationDialog").then((m) => ({ default: m.ExecutionQuotationDialog })),
);
import { Button } from "@/components/ui/button";
import {
  createProjectQuotation,
  decideProjectQuotation,
  listProjectQuotations,
  type ProjectQuotationRow,
} from "@/lib/project-quotations.functions";

const inr = (n: number) =>
  "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n || 0);

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  pending_head: "Pending with head",
  sent: "Waiting for customer approval",
  approved: "Approved — advance pending",
  denied: "Declined by customer",
  paid: "Paid — added to this project",
};

interface Props {
  projectId: string;
  projectName: string;
  /** Anyone working on the project can quote extra work. */
  canQuote?: boolean;
}

/**
 * Extra work quoted from inside a live project. The customer approves it on the
 * same public quotation link, pays the advance, finance confirms it, and the
 * amount is added to this project — the balance moves into the payment stages.
 */
export function ProjectQuotations({ projectId, canQuote = true }: Props) {
  const qc = useQueryClient();
  const list = useServerFn(listProjectQuotations);
  const create = useServerFn(createProjectQuotation);
  const decide = useServerFn(decideProjectQuotation);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ProjectQuotationRow | null>(null);

  const quotationsQuery = useQuery({
    queryKey: ["project-quotations", projectId],
    queryFn: () => list({ data: { projectId } }),
  });

  const createMutation = useMutation({
    mutationFn: (values: ExecValues) =>
      create({ data: { projectId, quotationId: editing?.id, ...values } }),
    onSuccess: (res) => {
      setOpen(false);
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ["project-quotations", projectId] });
      void qc.invalidateQueries({ queryKey: ["project-updates", projectId] });
      toast.success(
        res.state === "draft"
          ? `Draft ${res.quoteNumber} saved.`
          : res.state === "pending_head"
          ? `Quotation ${res.quoteNumber} sent to the head for approval.`
          : "emailed" in res && res.emailed
          ? `Quotation ${res.quoteNumber} emailed to the customer.`
          : `Quotation ${res.quoteNumber} sent to the customer.`,
      );
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const decideMutation = useMutation({
    mutationFn: (v: { quotationId: string; approve: boolean; note?: string }) => decide({ data: v }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ["project-quotations", projectId] });
      toast.success(r.state === "sent" ? "Approved and sent to the customer." : "Returned to the designer.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const rows = quotationsQuery.data?.rows ?? [];
  const isHead = !!quotationsQuery.data?.isHead;
  const initial: ExecInitial | null = editing
    ? {
        items: editing.items.map((item) => ({
          service_id: null,
          name: item.name,
          description: item.description ?? "",
          rate: item.rate ?? 0,
          quantity: item.quantity ?? 0,
          unit: item.unit ?? "",
          amount: item.amount,
          kind: "manual" as const,
        })),
        notes: editing.notes,
        stages: (editing.payment_schedule ?? []).map((s) => s.stage),
        gstEnabled: editing.gst_enabled,
      }
    : null;

  return (
    <section className="border-border mt-5 border-t pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="eyebrow">Execution quotation</p>
        {canQuote && (
          <Button size="sm" variant="outline" onClick={() => { setEditing(null); setOpen(true); }}>
            Create execution quotation
          </Button>
        )}
      </div>

      {quotationsQuery.isLoading && (
        <p className="loading-state text-muted-foreground mt-3 text-sm">Loading…</p>
      )}

      {!quotationsQuery.isLoading && rows.length === 0 && (
        <p className="text-muted-foreground mt-3 text-sm">
          No execution quotation yet. Draft save karo ya head ko bhejo — head approve karega tab customer ko jayegi.
        </p>
      )}

      {rows.length > 0 && (
        <ul className="mt-3 space-y-2">
          {rows.map((q) => (
            <li
              key={q.id}
              className="border-border flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2.5 text-sm"
            >
              <div className="min-w-0">
                <p className="font-medium">
                  {q.quote_number} · {inr(toNumber(q.total_amount))}
                </p>
                <p className="text-muted-foreground text-xs">
                  {(q.items ?? []).map((i) => i.name).join(", ") || "No services"} ·
                  advance {inr(toNumber(q.advance_amount))} ·{" "}
                  {new Date(q.created_at).toLocaleDateString("en-IN")}
                </p>
                {q.status === "draft" && q.revision_note ? (
                  <p className="text-destructive mt-1 text-xs">Head: {q.revision_note}</p>
                ) : null}
                {q.customer_remark ? (
                  <p className="text-muted-foreground mt-1 text-xs">
                    “{q.customer_remark}”
                  </p>
                ) : null}
              </div>
              <div className="flex items-center gap-3">
                <span className="bg-secondary text-secondary-foreground rounded-full px-2.5 py-0.5 text-xs">
                  {STATUS_LABEL[q.status] ?? q.status}
                </span>
                {(q.status === "draft" || (q.status === "pending_head" && isHead)) && (
                  <Button size="sm" variant="outline" onClick={() => { setEditing(q); setOpen(true); }}>
                    {q.status === "draft" ? "Edit" : "Edit / Review"}
                  </Button>
                )}
                {q.status === "pending_head" && isHead && (
                  <>
                    <Button size="sm" disabled={decideMutation.isPending} onClick={() => decideMutation.mutate({ quotationId: q.id, approve: true })}>
                      Approve & send
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={decideMutation.isPending}
                      onClick={() => {
                        const note = window.prompt("Designer ko kya change chahiye?") ?? undefined;
                        if (note === undefined) return;
                        decideMutation.mutate({ quotationId: q.id, approve: false, note });
                      }}
                    >
                      Send back
                    </Button>
                  </>
                )}
                {!q.gst_enabled && ["draft", "pending_head"].includes(q.status) && (
                  <span className="bg-destructive/10 text-destructive rounded-full px-2.5 py-0.5 text-xs">GST off — head approval</span>
                )}
                <a href={`/q/${q.public_token}/print`} target="_blank" rel="noreferrer" className="text-xs underline">
                  View PDF
                </a>
                {!["draft", "pending_head"].includes(q.status) && <a
                  href={`/q/${q.public_token}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs underline"
                >
                  Open link
                </a>}
              </div>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <Suspense fallback={null}>
          <ExecutionQuotationDialog
            open={open}
            onOpenChange={(o) => { setOpen(o); if (!o) setEditing(null); }}
            initial={initial}
            isHead={isHead}
            reviewMode={!!editing && editing.status === "pending_head" && isHead}
            saving={createMutation.isPending}
            onSubmit={(values) => createMutation.mutate(values)}
          />
        </Suspense>
      )}
    </section>
  );
}
