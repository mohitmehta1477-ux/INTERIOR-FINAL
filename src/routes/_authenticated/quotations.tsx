import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Download, Trash2 } from "lucide-react";
import { useCurrentUser } from "@/components/crm/AppShell";
import { deleteQuotation, cancelNonGstQuotation } from "@/lib/quotation-documents.functions";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/crm/AppShell";
import { PageHeader } from "@/components/crm/PageHeader";
import { DiscountApprovals } from "@/components/crm/DiscountApprovals";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { db } from "@/lib/crm/db";
import { downloadCsv } from "@/lib/export-csv";
import { quotationStatusLabel, quotationTone } from "@/lib/crm/types";
import { inr } from "@/lib/crm/money";
import { isHostingerBackend } from '@/lib/crm/backend';
import { HostingerQuotationDesk } from '@/components/crm/HostingerQuotationDesk';
import { errorMessage, toNumber, toText } from "@/lib/checked";

export const Route = createFileRoute("/_authenticated/quotations")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Quotations — Interior Home Expert CRM" },
      {
        name: "description",
        content:
          "Every quotation shared with a client, its approval state and advance payment.",
      },
      { property: "og:title", content: "Quotations — Interior Home Expert CRM" },
      {
        property: "og:description",
        content:
          "Every quotation shared with a client, its approval state and advance payment.",
      },
    ],
  }),
  component: () => isHostingerBackend ? <HostingerQuotationDesk /> : <QuotationsPage />,
});

const STATUS_OPTIONS = ["sent", "viewed", "approved", "denied", "paid", "cancelled"] as const;

const copyLink = async (token: string) => {
  const link = `${window.location.origin}/q/${token}`;
  try {
    await navigator.clipboard.writeText(link);
    toast.success("Customer link copied");
  } catch {
    toast.error(link);
  }
};

function QuotationsPage() {
  const qc = useQueryClient();
  const me = useCurrentUser();
  const isAdmin = me.data?.isSuperAdmin ?? false;
  const removeQuotation = useServerFn(deleteQuotation);
  const cancelQuotation = useServerFn(cancelNonGstQuotation);
  const [removing, setRemoving] = useState<string | null>(null);
  const quotationsQuery = useQuery({
    queryKey: ["quotations"],
    queryFn: () => db.listQuotations(),
  });
  const quotations = useMemo(() => quotationsQuery.data ?? [], [quotationsQuery.data]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<string>("all");

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return quotations.filter((row) => {
      if (status !== "all" && row.status !== status) return false;
      if (!q) return true;
      return [row.customer_name, row.quote_number]
        .filter(Boolean)
        .some((v) => toText(v).toLowerCase().includes(q));
    });
  }, [quotations, search, status]);

  // Long proposal history: render 25 at a time so the page stays quick.
  const [shown, setShown] = useState(25);
  useEffect(() => setShown(25), [search, status]);
  const page = visible.slice(0, shown);

  const pipeline = visible
    .filter((q) => q.status !== "denied")
    .reduce((s, q) => s + toNumber(q.total_amount ?? 0), 0);

  const exportCsv = () =>
    downloadCsv("quotations", visible, [
      { header: "Quote no.", value: (q) => q.quote_number },
      { header: "Version", value: (q) => q.version ?? "" },
      { header: "Customer", value: (q) => q.customer_name },
      { header: "Status", value: (q) => quotationStatusLabel(q.status) },
      { header: "Services", value: (q) => (q.items ?? []).map((i) => i.name).join(", ") },
      { header: "Area (sq. ft.)", value: (q) => q.area_sqft ?? "" },
      { header: "Rate", value: (q) => q.rate_per_sqft ?? "" },
      { header: "Total", value: (q) => toNumber(q.total_amount ?? 0) },
      { header: "Advance", value: (q) => toNumber(q.advance_amount ?? 0) },
      { header: "Sent at", value: (q) => new Date(q.sent_at).toLocaleString("en-IN") },
      { header: "Customer remark", value: (q) => q.customer_remark ?? "" },
    ]);

  return (
    <AppShell>
      <PageHeader
        eyebrow="Proposals"
        title="Quotations"
        subtitle={`${visible.length} quotation${
          visible.length === 1 ? "" : "s"
        } · open value ${inr(pipeline)}`}
      />

      <DiscountApprovals />



      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search customer or quote no."
          className="h-11 max-w-xs"
        />
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="border-border bg-card h-11 rounded-lg border px-3.5 text-sm outline-none"
        >
          <option value="all">All statuses</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>
              {quotationStatusLabel(s)}
            </option>
          ))}
        </select>
        <Button variant="outline" onClick={exportCsv} disabled={visible.length === 0}>
          <Download className="size-4" /> Export CSV
        </Button>
      </div>

      <div className="mt-8 space-y-3">
        {quotationsQuery.isLoading && (
          <p className="loading-state text-muted-foreground text-sm">Loading…</p>
        )}
        {!quotationsQuery.isLoading && visible.length === 0 && (
          <p className="text-muted-foreground text-sm">
            No quotations yet. Mark a lead “Interested” and create one from the lead desk.
          </p>
        )}
        {page.map((q) => (
          <article key={q.id} className="panel-interactive p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-section">{q.customer_name}</h2>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold tracking-[0.08em] uppercase ${quotationTone[q.status]}`}
                  >
                    {quotationStatusLabel(q.status)}
                  </span>
                </div>
                <p className="text-muted-foreground mt-1 text-sm">
                  {q.quote_number}
                  {q.version ? ` · v${q.version}` : ""} ·{" "}
                  {(q.items ?? []).map((i) => i.name).join(", ") || "No services"}
                </p>
                {q.area_sqft ? (
                  <p className="text-muted-foreground mt-1 text-xs">
                    Area {toNumber(q.area_sqft).toLocaleString("en-IN")} sq. ft.
                    {q.rate_per_sqft
                      ? ` · Rate ${inr(toNumber(q.rate_per_sqft))}/sq. ft.`
                      : ""}
                  </p>
                ) : null}
                <p className="text-muted-foreground mt-1 text-xs">
                  Sent {new Date(q.sent_at).toLocaleString("en-IN")}
                  {q.customer_remark ? ` · Customer said: ${q.customer_remark}` : ""}
                </p>
              </div>
              <div className="hairline sm:border-l sm:pl-6 sm:text-right">
                <p className="eyebrow">Quoted</p>
                <p className="numeral mt-1.5 text-xl">{inr(toNumber(q.total_amount))}</p>
                <p className="text-muted-foreground mt-1 text-xs">
                  Advance {inr(toNumber(q.advance_amount))}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  onClick={() => copyLink(q.public_token)}
                >
                  Copy link
                </Button>
                {isAdmin && !q.gst_enabled && q.status === "paid" ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-destructive mt-2 ml-2"
                    disabled={removing === q.id}
                    onClick={async () => {
                      if (!window.confirm(`Mark quotation ${q.quote_number} as cancelled?`)) return;
                      setRemoving(q.id);
                      try {
                        await cancelQuotation({ data: { id: q.id } });
                        toast.success("Quotation marked cancelled");
                        void qc.invalidateQueries({ queryKey: ["quotations"] });
                      } catch (e) {
                        toast.error(errorMessage(e));
                      } finally {
                        setRemoving(null);
                      }
                    }}
                  >
                    Mark cancelled
                  </Button>
                ) : null}
                {isAdmin ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-destructive mt-2 ml-2"
                    disabled={removing === q.id}
                    onClick={async () => {
                      if (!window.confirm(`Delete quotation ${q.quote_number}? This cannot be undone.`)) return;
                      setRemoving(q.id);
                      try {
                        await removeQuotation({ data: { id: q.id } });
                        toast.success("Quotation deleted");
                        void qc.invalidateQueries({ queryKey: ["quotations"] });
                      } catch (e) {
                        toast.error(errorMessage(e));
                      } finally {
                        setRemoving(null);
                      }
                    }}
                  >
                    <Trash2 className="size-3.5" /> Delete
                  </Button>
                ) : null}
              </div>
            </div>
          </article>
        ))}

        {visible.length > page.length ? (
          <div className="flex flex-col items-center gap-2 py-4">
            <Button variant="outline" onClick={() => setShown((n) => n + 25)}>
              Load 25 more
            </Button>
            <p className="text-muted-foreground text-xs">
              Showing {page.length} of {visible.length} quotations
            </p>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
