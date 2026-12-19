import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";

import { getPublicReceipt } from "@/lib/receipts.functions";
import { isHostingerBackend } from '@/lib/crm/backend';
import { HostingerReceipt } from '@/components/crm/HostingerReceipt';

export const Route = createFileRoute("/receipt/$token")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Payment receipt — Interior Home Expert" },
      {
        name: "description",
        content:
          "Official payment receipt with GST breakup for your interior project instalment.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Payment receipt — Interior Home Expert" },
      {
        property: "og:description",
        content: "Official payment receipt with GST breakup for your interior project.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ReceiptRoute,
  errorComponent: () => (
    <main className="p-10 text-sm">This receipt link is not valid any more.</main>
  ),
  notFoundComponent: () => <main className="p-10 text-sm">Receipt not found.</main>,
});

const inr = (n: number) =>
  "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(n || 0);

const fmtDate = (at: string | null) =>
  at ? new Date(at).toLocaleDateString("en-IN", { dateStyle: "long" }) : "—";

const PURPOSE_LABEL: Record<string, string> = {
  advance: "Project advance",
  balance: "Instalment / balance payment",
};

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-6 py-1.5 text-[13px]">
      <span className="text-[#8a7f72]">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
}

function ReceiptPage() {
  const { token } = Route.useParams();
  const load = useServerFn(getPublicReceipt);
  const query = useQuery({
    queryKey: ["receipt", token],
    queryFn: () => load({ data: { token } }),
  });

  if (query.isLoading) {
    return <main className="p-10 text-sm text-[#8a7f72]">Preparing receipt…</main>;
  }

  const doc = query.data;
  if (!doc) {
    return (
      <main className="p-10 text-sm">
        A receipt is available only once the payment has been verified by our finance
        team.
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#f6f3ee] py-8 print:bg-white print:py-0">
      <div className="mx-auto flex max-w-[210mm] justify-end px-4 pb-4 print:hidden">
        <button
          type="button"
          onClick={() => window.print()}
          className="rounded-full bg-[#1c1a17] px-5 py-2.5 text-[12px] font-semibold tracking-[0.16em] text-[#e7d3b1] uppercase"
        >
          Download / print PDF
        </button>
      </div>

      <section className="doc-page relative mx-auto w-full max-w-[210mm] bg-white px-[16mm] py-[14mm] text-[#1c1a17] shadow-sm print:shadow-none">
        <header className="flex items-start justify-between gap-8 border-b border-[#c8a06a]/40 pb-5">
          <div>
            <h1 className="text-[15px] font-semibold tracking-[0.16em] uppercase">
              {doc.company.name}
            </h1>
            {doc.company.address ? (
              <p className="mt-1 max-w-[70mm] text-[11px] text-[#8a7f72]">
                {doc.company.address}
              </p>
            ) : null}
            <p className="mt-1 text-[11px] text-[#8a7f72]">
              {[doc.company.phone, doc.company.website].filter(Boolean).join(" · ")}
            </p>
            {doc.company.gstin ? (
              <p className="mt-1 text-[11px] text-[#8a7f72]">GSTIN {doc.company.gstin}</p>
            ) : null}
          </div>
          <div className="text-right">
            <p className="text-[10px] tracking-[0.22em] text-[#8a7f72] uppercase">
              Payment receipt
            </p>
            <p className="mt-1 text-[13px] font-semibold">{doc.receipt_no}</p>
            <p className="text-[11px] text-[#8a7f72]">Paid on {fmtDate(doc.paid_on)}</p>
          </div>
        </header>

        <div className="mt-6 grid gap-6 sm:grid-cols-2">
          <div>
            <p className="text-[10px] tracking-[0.22em] text-[#8a7f72] uppercase">
              Received from
            </p>
            <p className="mt-1 text-[14px] font-semibold">{doc.customer_name}</p>
            {doc.customer_email ? (
              <p className="text-[11px] text-[#8a7f72]">{doc.customer_email}</p>
            ) : null}
          </div>
          <div className="sm:text-right">
            <p className="text-[10px] tracking-[0.22em] text-[#8a7f72] uppercase">
              Against
            </p>
            <p className="mt-1 text-[13px] font-medium">
              {PURPOSE_LABEL[doc.purpose] ?? doc.purpose}
            </p>
            <p className="text-[11px] text-[#8a7f72]">
              {[doc.quote_number, doc.project_name].filter(Boolean).join(" · ") || "—"}
            </p>
          </div>
        </div>

        <div className="mt-7 rounded-xl border border-[#e4dcd0] p-5">
          {doc.gst_enabled ? (
            <>
              <Row label="Taxable value" value={inr(doc.taxable_amount)} />
              <Row label={`GST @ ${doc.gst_percent}%`} value={inr(doc.gst_amount)} />
            </>
          ) : (
            <Row label="Amount received" value={inr(doc.amount)} />
          )}
          <div className="mt-3 flex justify-between gap-6 border-t border-[#e4dcd0] pt-3">
            <span className="text-[11px] tracking-[0.18em] uppercase">Total received</span>
            <span className="text-[16px] font-semibold">{inr(doc.amount)}</span>
          </div>
          <p className="mt-2 text-[11px] text-[#8a7f72]">
            Mode of payment: {doc.method === "cash" ? "Cash" : "Online transfer / UPI"}
            {doc.gst_enabled ? " · Amounts are GST inclusive." : " · GST not applicable."}
          </p>
        </div>

        <p className="mt-6 text-[11px] leading-relaxed text-[#8a7f72]">
          This is a computer-generated receipt for the amount verified by our finance
          team. Please retain it for your records. For any correction, reply to the email
          this receipt was shared from.
        </p>

        <p className="mt-8 text-[10px] tracking-[0.2em] text-[#8a7f72] uppercase">
          Generated on {fmtDate(doc.issued_on)}
        </p>
      </section>
    </main>
  );
}

function ReceiptRoute() {
  const { token } = Route.useParams();
  return isHostingerBackend ? <HostingerReceipt token={token} /> : <ReceiptPage />;
}
