import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect } from "react";
import { isHostingerBackend } from '@/lib/crm/backend';
import { hostingerPublicQuotation, type HostingerQuotationDocument } from '@/lib/crm/hostinger-public-quotation';

import { Button } from "@/components/ui/button";
import { BRAND_NAME } from "@/lib/brand";
import { getPublicQuotationDocument } from "@/lib/quotation-documents.functions";
import { deliverablesForItems } from "@/lib/service-deliverables";
import { toNumber } from "@/lib/checked";

export const Route = createFileRoute("/q_/$token/print")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Quotation document — Interior Home Expert" },
      { name: "description", content: "Printable quotation with services, payment terms and conditions." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Quotation document — Interior Home Expert" },
      { property: "og:description", content: "Printable quotation with services, payment terms and conditions." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: QuotationPrintPage,
  errorComponent: () => <main className="p-10 text-sm">This quotation link is no longer valid.</main>,
  notFoundComponent: () => <main className="p-10 text-sm">Document not found.</main>,
});

const inr = (value: number) =>
  "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(value || 0);

const fmtDate = (at: string | null | undefined) =>
  at ? new Date(at).toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" }) : "—";

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border py-1.5 last:border-0">
      <dt className="text-[9px] font-semibold uppercase text-muted-foreground">{label}</dt>
      <dd className="text-right text-[10px] font-medium">{value}</dd>
    </div>
  );
}

function QuotationPrintPage() {
  const { token } = Route.useParams();
  const fetchDocument = useServerFn(getPublicQuotationDocument);
  const documentQuery = useQuery({
    queryKey: ["quotation-document", token],
    queryFn: () => isHostingerBackend ? hostingerPublicQuotation<HostingerQuotationDocument>('document',{ token }) : fetchDocument({ data: { token } }),
  });
  const doc = documentQuery.data;

  useEffect(() => {
    if (!doc) return undefined;
    const id = window.setTimeout(() => window.print(), 600);
    return () => window.clearTimeout(id);
  }, [doc]);

  if (documentQuery.isLoading) {
    return <main className="p-10 text-sm text-muted-foreground">Preparing document…</main>;
  }
  if (!doc) return <main className="p-10 text-sm">This quotation link is not valid.</main>;

  const q = doc.quotation;
  const items = q.items ?? [];
  const deliverables = (doc as { deliverables?: string[] }).deliverables ?? deliverablesForItems(items);
  const billing = doc.billing;
  const company = billing.company_name || BRAND_NAME;
  const serviceName = q.purpose === "Execution"
    ? "Execution Quotation"
    : items[0]?.name === "Site Visit"
    ? "Site Supervision"
    : items[0]?.name || q.purpose || "Professional Services";
  const total = toNumber(q.total_amount) || 0;
  const advance = toNumber(q.advance_amount) || 0;
  const balance = Math.max(total - advance, 0);
  const schedule = (q.payment_schedule ?? []).filter(
    (stage) => stage.stage && toNumber(stage.amount) >= 0,
  );
  const paymentTerms = schedule.length
    ? schedule
    : [
        { stage: "Advance to start work", amount: advance },
        ...(balance > 0 ? [{ stage: "Balance on completion", amount: balance }] : []),
      ];
  const footer = [billing.website, billing.phone, billing.address].filter(Boolean).join(" · ");

  return (
    <main className="min-h-screen bg-quote-paper py-6 font-[Arial,sans-serif] [&_h1]:font-[Arial,sans-serif] [&_h2]:font-[Arial,sans-serif] [&_h3]:font-[Arial,sans-serif] print:bg-card print:py-0">
      <style>{`
        @page { size: A4; margin: 0; }
        @media print { html, body { background: white; } }
      `}</style>

      <div className="mx-auto mb-4 flex w-full max-w-[210mm] items-center justify-between px-2 print:hidden">
        <p className="font-mono text-xs text-muted-foreground">{q.quote_number}</p>
        <Button size="sm" onClick={() => window.print()}>Print / Save as PDF</Button>
      </div>

      <article className="mx-auto min-h-[297mm] w-full max-w-[210mm] bg-card text-quote-ink shadow-raised print:shadow-none">
        <header className="px-4 pb-[8mm] pt-[12mm] sm:px-[14mm] print:px-[14mm]">
          <div className="flex flex-wrap items-start justify-between gap-5 sm:flex-nowrap sm:gap-8 print:flex-nowrap">
            <img
              src="/logo.png"
              alt={company}
              className="h-[20mm] w-auto max-w-[90mm] object-contain object-left"
            />
            <div className="text-right">
              <h1 className="font-sans text-[28px] font-bold leading-none text-foreground">Quotation</h1>
              <p className="mt-2 text-[10px] font-semibold text-primary">{serviceName}</p>
            </div>
          </div>
          <div className="mt-8 grid grid-cols-2 gap-4 text-[10px] leading-relaxed sm:gap-10 print:gap-10">
            <div>
              <p className="text-muted-foreground">Billed To:</p>
              <p className="mt-1 font-semibold">{q.customer_name}</p>
              {q.customer_email ? <p className="text-muted-foreground">{q.customer_email}</p> : null}
              {q.customer_phone ? <p className="text-muted-foreground">{q.customer_phone}</p> : null}
              {q.customer_address ? <p className="max-w-[80mm] text-muted-foreground">{q.customer_address}</p> : null}
            </div>
            <div className="text-right">
              <p className="text-muted-foreground">Billed From:</p>
              <p className="mt-1 font-semibold">{company}</p>
              {billing.phone ? <p className="text-muted-foreground">{billing.phone}</p> : null}
              {billing.address ? <p className="text-muted-foreground">{billing.address}</p> : null}
              {billing.website ? <p className="text-muted-foreground">{billing.website}</p> : null}
              {q.gst_enabled && billing.gstin ? <p className="text-muted-foreground">GSTIN: {billing.gstin}</p> : null}
            </div>
          </div>
          <div className="mt-8">
            <p className="break-words font-mono text-[18px] font-semibold text-primary">{q.quote_number}</p>
            <p className="mt-2 text-[10px] text-muted-foreground">Quotation Date: {fmtDate(q.sent_at ?? q.created_at)}</p>
            {q.version > 1 ? <p className="text-[10px] text-muted-foreground">V{q.version}</p> : null}
          </div>
        </header>

        <div className="space-y-5 px-4 py-[9mm] sm:px-[14mm] print:px-[14mm]">
          <section>
            <table className="w-full border-collapse text-[10px]">
              <thead>
                <tr className="bg-muted text-left text-muted-foreground">
                  <th className="border border-border px-2 py-2 font-medium">#</th>
                  <th className="border border-border px-2 py-2 font-medium">Service / Deliverable</th>
                  <th className="border border-border px-2 py-2 text-center font-medium">Qty</th>
                  <th className="border border-border px-2 py-2 text-right font-medium">Rate</th>
                  <th className="border border-border px-2 py-2 text-right font-medium">Price (INR)</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, index) => (
                  <tr key={`${item.name}-${index}`} className="align-top">
                    <td className="w-7 border border-border px-2 py-2 text-muted-foreground">{index + 1}</td>
                    <td className="border border-border px-2 py-2">
                      <p className="font-semibold">{item.name}</p>
                      {item.description ? (
                        <p className="mt-1 max-w-[120mm] text-[9px] leading-relaxed text-muted-foreground">{item.description}</p>
                      ) : null}
                    </td>
                    <td className="border border-border px-2 py-2 text-center">{("quantity" in item && Number(item.quantity)) || 1}</td>
                    <td className="border border-border px-2 py-2 text-right">{item.rate ? inr(toNumber(item.rate)) : "—"}</td>
                    <td className="border border-border px-2 py-2 text-right font-semibold">{inr(toNumber(item.amount))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="ml-auto mt-2 w-[70mm] space-y-0.5 text-[10px]">
              <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span>{inr(toNumber(q.subtotal ?? 0))}</span></div>
              {toNumber(q.discount_amount ?? 0) > 0 ? (
                <div className="flex justify-between"><span className="text-muted-foreground">Discount</span><span>− {inr(Number(q.discount_amount))}</span></div>
              ) : null}
              {q.gst_enabled ? (
                <div className="flex justify-between"><span className="text-muted-foreground">GST ({toNumber(q.tax_percent ?? 18)}%)</span><span>{inr(toNumber(q.gst_amount ?? 0))}</span></div>
              ) : null}
              <div className="flex justify-between border-t border-foreground pt-1 font-semibold"><span>Total{q.gst_enabled ? " (incl. GST)" : ""}</span><span>{inr(total)}</span></div>
            </div>
            {deliverables.length > 0 && (
              <div className="mt-3 text-[9.5px]">
                <p className="font-semibold uppercase text-muted-foreground">Deliverables</p>
                <ol className="mt-1 grid list-decimal grid-cols-2 gap-x-6 gap-y-0.5 pl-4">
                  {deliverables.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ol>
              </div>
            )}
          </section>

          {(q.purpose || q.special_requirements || q.notes) && (
            <section className="border-l-2 border-quote-gold bg-quote-paper px-4 py-3 text-[9.5px] leading-relaxed">
              {q.purpose && q.purpose !== "Execution" ? <p><strong>Purpose:</strong> {q.purpose}</p> : null}
              {q.special_requirements ? <p className="mt-1"><strong>Client requirement:</strong> {q.special_requirements}</p> : null}
              {q.notes ? <p className="mt-1"><strong>Notes:</strong> {q.notes}</p> : null}
            </section>
          )}

          <section className="grid gap-6 sm:grid-cols-2 sm:gap-8 print:grid-cols-2">
            <div>
               <h2 className="border-b-2 border-quote-gold pb-2 text-[18px] font-semibold">Payment terms</h2>
              <dl className="mt-2">
                {paymentTerms.map((stage, index) => (
                  <DetailRow key={`${stage.stage}-${index}`} label={stage.stage} value={inr(toNumber(stage.amount))} />
                ))}
              </dl>
            </div>
            <div>
               <h2 className="border-b-2 border-quote-gold pb-2 text-[18px] font-semibold">Payment details</h2>
              <dl className="mt-2">
                <DetailRow label="Account name" value={billing.account_name || "—"} />
                <DetailRow label="Bank" value={billing.bank_name || "—"} />
                <DetailRow label="Account no." value={billing.account_number || "—"} />
                <DetailRow label="IFSC" value={billing.ifsc || "—"} />
                {doc.upiId ? <DetailRow label="UPI" value={doc.upiId} /> : null}
              </dl>
            </div>
          </section>

          <section>
             <h2 className="border-b-2 border-quote-gold pb-2 text-[18px] font-semibold">Terms &amp; conditions</h2>
            <ol className="mt-2 grid grid-cols-2 gap-x-8 gap-y-1 text-[8.5px] leading-relaxed text-muted-foreground">
              {doc.terms.map((term, index) => (
                <li key={index} className="flex gap-2">
                  <span className="font-mono text-quote-gold">{String(index + 1).padStart(2, "0")}</span>
                  <span>{term}</span>
                </li>
              ))}
            </ol>
          </section>

          <footer className="border-t border-border pt-3 text-center text-[8px] text-muted-foreground">
             <p>{footer || company}{q.gst_enabled && billing.gstin ? ` · GSTIN ${billing.gstin}` : ""}</p>
            <p className="mt-1">This quotation is confidential.</p>
          </footer>
        </div>
      </article>
    </main>
  );
}