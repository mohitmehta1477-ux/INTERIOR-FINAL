import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { listQuotationStatusHistory } from "@/lib/quotations.functions";

export interface QuotationHistoryTarget {
  id: string;
  quoteNumber: string;
  version: number;
}

const statusTone: Record<string, string> = {
  draft: "bg-secondary text-secondary-foreground",
  sent: "bg-accent/15 text-accent",
  viewed: "bg-accent/15 text-accent",
  approved: "bg-emerald-500/15 text-emerald-600",
  paid: "bg-emerald-500/15 text-emerald-600",
  denied: "bg-destructive/12 text-destructive",
  superseded: "bg-secondary text-secondary-foreground",
  pending_manager: "bg-amber-500/15 text-amber-700",
  manager_approved: "bg-emerald-500/15 text-emerald-600",
  manager_rejected: "bg-destructive/12 text-destructive",
};

const statusLabel: Record<string, string> = {
  pending_manager: "Pending with manager",
  manager_approved: "Manager approved",
  manager_rejected: "Manager rejected",
};

function fmt(at: string) {
  return new Date(at).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function QuotationHistoryDialog({
  target,
  onOpenChange,
  nameOf,
}: {
  target: QuotationHistoryTarget | null;
  onOpenChange: (open: boolean) => void;
  nameOf: (id: string | null) => string;
}) {
  const fetchHistory = useServerFn(listQuotationStatusHistory);
  const historyQuery = useQuery({
    queryKey: ["quotation-history", target?.id],
    queryFn: () => fetchHistory({ data: { quotationId: target!.id } }),
    enabled: target !== null,
  });

  const rows = historyQuery.data ?? [];

  return (
    <Dialog open={target !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {target ? `${target.quoteNumber} · v${target.version}` : "Quotation history"}
          </DialogTitle>
          <DialogDescription>
            Every status change recorded for this quotation version.
          </DialogDescription>
        </DialogHeader>

        {historyQuery.isLoading && (
          <p className="loading-state text-muted-foreground text-sm">Loading history…</p>
        )}
        {!historyQuery.isLoading && rows.length === 0 && (
          <p className="text-muted-foreground text-sm">
            Nothing recorded for this version yet.
          </p>
        )}

        <ol className="space-y-3">
          {rows.map((row) => (
            <li key={row.id} className="border-border/70 border-l-2 pl-3">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase ${
                    statusTone[row.status] ?? "bg-secondary text-secondary-foreground"
                  }`}
                >
                  {statusLabel[row.status] ?? row.status}
                </span>
                <span className="text-muted-foreground text-xs">
                  {fmt(row.created_at)}
                </span>
              </div>
              {row.note && <p className="mt-0.5 text-sm leading-relaxed">{row.note}</p>}
              <p className="text-muted-foreground mt-0.5 text-xs">
                {row.actor_id ? nameOf(row.actor_id) : "Customer / system"}
              </p>
            </li>
          ))}
        </ol>
      </DialogContent>
    </Dialog>
  );
}
