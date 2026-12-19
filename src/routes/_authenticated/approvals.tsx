import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { hostingerOps, useCrmFn } from "@/lib/crm/hostinger-ops";
import { isHostingerBackend } from "@/lib/crm/backend";
import { decideHostingerQuotationReview } from "@/lib/crm/adapter.hostinger";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { AppShell } from "@/components/crm/AppShell";
import { PageHeader } from "@/components/crm/PageHeader";
import { Button } from "@/components/ui/button";
import { listMyApprovals } from "@/lib/approvals.functions";
import { decideSiteVisit } from "@/lib/visit-requests.functions";
import { decideProjectQuotation } from "@/lib/project-quotations.functions";

export const Route = createFileRoute("/_authenticated/approvals")({
  head: () => ({
    meta: [
      { title: "Approvals — Interior Home Expert CRM" },
      { name: "description", content: "All requests waiting for your approval in one place." },
      { property: "og:title", content: "Approvals — Interior Home Expert CRM" },
      { property: "og:description", content: "All requests waiting for your approval in one place." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ApprovalsPage,
});

const KIND: Record<string, string> = { site_visit: "Site visit", discount: "Discount", gst: "Remove GST", exec_quote: "Execution quotation" };

function ApprovalsPage() {
  const qc = useQueryClient();
  const list = useCrmFn(listMyApprovals, hostingerOps.listMyApprovals);
  const decide = useCrmFn(decideSiteVisit, hostingerOps.decideSiteVisit);
  const q = useQuery({ queryKey: ["my-approvals"], queryFn: () => list(), refetchInterval: 60_000 });
  const m = useMutation({
    mutationFn: (v: { id: string; approve: boolean }) => decide({ data: v }),
    onSuccess: (_r, v) => {
      toast.success(v.approve ? "Approved" : "Rejected");
      void qc.invalidateQueries({ queryKey: ["my-approvals"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const decideQ = useServerFn(decideProjectQuotation);
  const mq = useMutation({
    mutationFn: (v: { quotationId: string; approve: boolean; note?: string }) => decideQ({ data: v }),
    onSuccess: (_r, v) => {
      toast.success(v.approve ? "Approved and sent to the customer." : "Returned to the designer.");
      void qc.invalidateQueries({ queryKey: ["my-approvals"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const hq = useMutation({
    mutationFn: (v: { id: string; approve: boolean }) => decideHostingerQuotationReview(v.id, v.approve ? "approve" : "reject"),
    onSuccess: (_r, v) => {
      toast.success(v.approve ? "Approved" : "Rejected");
      void qc.invalidateQueries({ queryKey: ["my-approvals"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const items = q.data ?? [];

  return (
    <AppShell>
      <PageHeader eyebrow="Heads" title="Approvals" subtitle="Requests waiting for your decision." />
      <div className="mt-6 space-y-3">
        {q.isLoading && <p className="loading-state text-muted-foreground text-sm">Loading…</p>}
        {!q.isLoading && items.length === 0 && (
          <div className="panel p-8 text-center text-sm text-muted-foreground">No pending approvals. All clear!</div>
        )}
        {items.map((it) => (
          <div key={`${it.kind}-${it.id}`} className="panel flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <span className="bg-primary/10 text-primary rounded-full px-2 py-0.5 text-xs font-semibold">{KIND[it.kind]}</span>
              <p className="mt-1.5 font-semibold">{it.title}</p>
              <p className="text-muted-foreground text-sm">{it.detail}</p>
              <p className="text-muted-foreground mt-0.5 text-xs">
                By {it.requester} · {new Date(it.created_at).toLocaleString("en-IN")}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {isHostingerBackend && (it.kind === "discount" || it.kind === "gst") && (
                <>
                  <Button size="sm" disabled={hq.isPending} onClick={() => hq.mutate({ id: it.id, approve: true })}>Approve</Button>
                  <Button size="sm" variant="outline" disabled={hq.isPending} onClick={() => hq.mutate({ id: it.id, approve: false })}>Reject</Button>
                </>
              )}
              {it.kind === "site_visit" && (
                <>
                  <Button size="sm" disabled={m.isPending} onClick={() => m.mutate({ id: it.id, approve: true })}>Approve</Button>
                  <Button size="sm" variant="outline" disabled={m.isPending} onClick={() => m.mutate({ id: it.id, approve: false })}>Reject</Button>
                </>
              )}
              {it.kind === "exec_quote" && (
                <>
                  <Button size="sm" variant="outline" asChild>
                    <a href={`/q/${it.token}/print`} target="_blank" rel="noreferrer">View PDF</a>
                  </Button>
                  <Button size="sm" disabled={mq.isPending} onClick={() => mq.mutate({ quotationId: it.id, approve: true })}>Approve & send</Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={mq.isPending}
                    onClick={() => {
                      const note = window.prompt("What should the designer change?");
                      if (note === null) return;
                      mq.mutate({ quotationId: it.id, approve: false, note });
                    }}
                  >
                    Send back
                  </Button>
                </>
              )}
              <Button size="sm" variant="ghost" asChild>
                <Link to={it.link}>Open</Link>
              </Button>
            </div>
          </div>
        ))}
      </div>
    </AppShell>
  );
}
