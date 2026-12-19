import { useQuery } from "@tanstack/react-query";
import { hostingerOps, useCrmFn } from "@/lib/crm/hostinger-ops";
import { createFileRoute } from "@tanstack/react-router";
import { AlertTriangle, Download } from "lucide-react";
import { useMemo, useState } from "react";

import { AppShell, useCurrentUser } from "@/components/crm/AppShell";
import { PageHeader } from "@/components/crm/PageHeader";
import { Button } from "@/components/ui/button";
import { FINANCE_ROLES } from "@/lib/crm/types";
import { getReconciliation, type ReconRow } from "@/lib/reconciliation.functions";

export const Route = createFileRoute("/_authenticated/reconciliation")({
  head: () => ({
    meta: [
      { title: "Payment reconciliation — Interior Home Expert CRM" },
      {
        name: "description",
        content:
          "Cross-check received money against outstanding balances and spot refund or reversal mismatches project by project.",
      },
      {
        property: "og:title",
        content: "Payment reconciliation — Interior Home Expert CRM",
      },
      {
        property: "og:description",
        content:
          "Cross-check received money against outstanding balances and spot refund or reversal mismatches project by project.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ReconciliationPage,
});

const inr = (n: number) =>
  "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n || 0);

function csvCell(value: string | number | null) {
  const text = value == null ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadCsv(rows: ReconRow[]) {
  const head = [
    "Project",
    "Customer",
    "Project value",
    "Advance",
    "Stages paid",
    "Received",
    "Under verification",
    "Outstanding",
    "Audit trail net",
    "Refunded",
    "Reversed",
    "Inconsistencies",
  ];
  const body = rows.map((r) => [
    r.projectName,
    r.customerName,
    r.totalAmount,
    r.advancePaid,
    r.stagesPaid,
    r.received,
    r.underVerification,
    r.outstanding,
    r.ledgerReceived,
    r.refunded,
    r.reversals,
    r.flags.map((f) => f.label).join("; "),
  ]);
  const csv = [head, ...body].map((line) => line.map(csvCell).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `reconciliation-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "warn" | undefined;
}) {
  return (
    <div className="panel p-5">
      <p className="eyebrow">{label}</p>
      <p
        className={`mt-2 text-section ${tone === "warn" ? "text-destructive" : ""}`}
      >
        {value}
      </p>
    </div>
  );
}

function ReconciliationPage() {
  const me = useCurrentUser();
  const load = useCrmFn(getReconciliation, hostingerOps.getReconciliation);
  const [onlyFlagged, setOnlyFlagged] = useState(false);

  const roles = me.data?.roles ?? [];
  const isSuperAdmin = me.data?.isSuperAdmin ?? false;
  const canOpen = isSuperAdmin || roles.some((r) => FINANCE_ROLES.includes(r));

  const recon = useQuery({
    queryKey: ["reconciliation"],
    queryFn: () => load({}),
    enabled: canOpen,
  });

  const rows = useMemo(() => recon.data?.rows ?? [], [recon.data?.rows]);
  const summary = recon.data?.summary;
  const visible = useMemo(
    () => (onlyFlagged ? rows.filter((r) => r.flags.length > 0) : rows),
    [rows, onlyFlagged],
  );

  if (me.isLoading) {
    return (
      <AppShell>
        <p className="loading-state text-muted-foreground text-sm">Loading…</p>
      </AppShell>
    );
  }

  if (!canOpen) {
    return (
      <AppShell>
        <PageHeader
          eyebrow="Finance"
          title="Payment reconciliation"
          subtitle="Only the finance team can open reconciliation."
        />
      </AppShell>
    );
  }

  return (
    <AppShell>
      <PageHeader
        eyebrow="Finance"
        title="Payment reconciliation"
        subtitle="Received so far vs outstanding, cross-checked against the payment audit trail."
      />

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Project value" value={inr(summary?.totalAmount ?? 0)} />
        <Stat label="Received so far" value={inr(summary?.received ?? 0)} />
        <Stat label="Still to collect" value={inr(summary?.outstanding ?? 0)} />
        <Stat
          label="Under verification"
          value={inr(summary?.underVerification ?? 0)}
        />
        <Stat label="Refunded" value={inr(summary?.refunded ?? 0)} />
        <Stat label="Reversed" value={inr(summary?.reversals ?? 0)} />
        <Stat
          label="Projects flagged"
          value={String(summary?.flagged ?? 0)}
          tone={summary?.flagged ? "warn" : undefined}
        />
        <Stat label="Projects checked" value={String(summary?.projects ?? 0)} />
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Button
          variant={onlyFlagged ? "default" : "outline"}
          size="sm"
          onClick={() => setOnlyFlagged((v) => !v)}
        >
          {onlyFlagged ? "Showing only inconsistencies" : "Show only inconsistencies"}
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => downloadCsv(rows)}
          disabled={!rows.length}
        >
          <Download className="mr-2 h-4 w-4" /> Download CSV
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => recon.refetch()}
          disabled={recon.isFetching}
        >
          {recon.isFetching ? "Re-checking…" : "Re-check"}
        </Button>
      </div>

      {recon.isLoading ? (
        <p className="text-muted-foreground mt-8 text-sm">Cross-checking the books…</p>
      ) : recon.isError ? (
        <p className="text-destructive mt-8 text-sm">
          {(recon.error).message}
        </p>
      ) : visible.length === 0 ? (
        <div className="panel mt-8 p-10 text-center">
          <p className="eyebrow">All clear</p>
          <p className="text-muted-foreground mt-2 text-sm">
            {onlyFlagged
              ? "No project has a refund, reversal or balance mismatch right now."
              : "No projects to reconcile yet."}
          </p>
        </div>
      ) : (
        <div className="mt-8 space-y-4">
          {visible.map((r) => (
            <section key={r.projectId} className="panel space-y-4 p-6">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4 sm:flex sm:flex-wrap sm:justify-between">
                <div className="min-w-0">
                  <p className="eyebrow">{r.customerName ?? "Customer not set"}</p>
                  <h2 className="mt-1 truncate text-section">{r.projectName}</h2>
                </div>
                {r.flags.length ? (
                  <span className="pill text-destructive shrink-0">
                    <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
                    {r.flags.length} to check
                  </span>
                ) : (
                  <span className="pill shrink-0">Balanced</span>
                )}
              </div>

              <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3 lg:grid-cols-6">
                {[
                  ["Project value", inr(r.totalAmount)],
                  ["Advance", inr(r.advancePaid)],
                  ["Stages paid", inr(r.stagesPaid)],
                  ["Received", inr(r.received)],
                  ["Under verification", inr(r.underVerification)],
                  ["Outstanding", inr(r.outstanding)],
                  ["Audit trail net", inr(r.ledgerReceived)],
                  ["Refunded", inr(r.refunded)],
                  ["Reversed", inr(r.reversals)],
                ].map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-muted-foreground text-xs">{label}</dt>
                    <dd className="mt-0.5 font-medium">{value}</dd>
                  </div>
                ))}
              </dl>

              {r.flags.length ? (
                <ul className="space-y-2">
                  {r.flags.map((f) => (
                    <li
                      key={f.code}
                      className="hairline rounded-lg border p-3 text-sm"
                    >
                      <p className="text-destructive font-medium">{f.label}</p>
                      <p className="text-muted-foreground mt-1">{f.detail}</p>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
        </div>
      )}
    </AppShell>
  );
}
