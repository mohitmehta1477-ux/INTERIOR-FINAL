/**
 * Live A4 preview of the printed quotation document. It mirrors the markup of
 * src/routes/q.$token.print.tsx one-for-one (same pages, type scale, spacing
 * and sections) so what the super admin sees here is exactly what prints. Only
 * the quotation figures are sample data; every company field comes from the
 * unsaved settings form values.
 */

import { useEffect, useRef, useState } from "react";

export interface QuotationPreviewValues {
  companyName: string;
  gstin: string;
  address: string;
  phone: string;
  website: string;
  accountName: string;
  bankName: string;
  accountNumber: string;
  ifsc: string;
  ratePerSqft: string;
  terms: string;
}

const inr = (n: number) =>
  "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n || 0);

const fmtDate = (at: string | null) =>
  at ? new Date(at).toLocaleDateString("en-IN", { dateStyle: "long" }) : "—";

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  sent: "Awaiting approval",
  viewed: "Viewed by client",
  approved: "Approved",
  denied: "Revision requested",
  paid: "Advance received",
  superseded: "Superseded",
};

/** Sample quotation used only to fill the layout. */
const SAMPLE = {
  quote_number: "QT-2026-014",
  version: 2,
  status: "sent",
  customer_name: "Sample client",
  customer_email: "client@example.com",
  created_at: new Date().toISOString(),
  area_sqft: 660,
  discount_percent: 5,
  gst_enabled: true,
  revision_note: "",
  notes: "",
  items: [
    { name: "Living room", sqft: 320 },
    { name: "Master bedroom", sqft: 210 },
    { name: "Modular kitchen", sqft: 130 },
  ],
};

/** Same page shell as the print route, minus the print-only break classes. */
function Page({ children }: { children: React.ReactNode }) {
  return (
    <section className="doc-page relative mx-auto mb-8 flex h-[297mm] w-[210mm] flex-col bg-white px-[16mm] py-[14mm] text-[#1c1a17] shadow-sm">
      {children}
    </section>
  );
}

function initialsOf(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 3)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "IHE"
  );
}

function Watermark({ mark }: { mark: string }) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
    >
      <span className="-rotate-[28deg] text-[86px] font-semibold tracking-[0.28em] text-[#c8a06a]/[0.07]">
        {mark}
      </span>
    </div>
  );
}

function Brand({
  subtitle,
  company,
  mark,
  tagline,
}: {
  subtitle: string;
  company: string;
  mark: string;
  tagline: string;
}) {
  return (
    <div className="flex items-start justify-between gap-8 border-b border-[#c8a06a]/40 pb-5">
      <div>
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#1c1a17] text-[13px] font-semibold tracking-[0.18em] text-[#e7d3b1]">
            {mark}
          </span>
          <div>
            <p className="text-[15px] font-semibold tracking-[0.16em] uppercase">{company}</p>
            <p className="text-[10px] tracking-[0.22em] text-[#8a7f72] uppercase">{tagline}</p>
          </div>
        </div>
      </div>
      <p className="pt-1 text-[10px] tracking-[0.22em] text-[#8a7f72] uppercase">{subtitle}</p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-6 border-b border-dashed border-[#e4ddd2] py-1.5 last:border-0">
      <span className="text-[10.5px] tracking-[0.14em] text-[#8a7f72] uppercase">{label}</span>
      <span className="text-right text-[12.5px] font-medium">{value}</span>
    </div>
  );
}

export function QuotationPreview({ value }: { value: QuotationPreviewValues }) {
  const company = value.companyName.trim() || "Interior Home Expert";
  const mark = initialsOf(company);
  const tagline = "Design · Build · Handover";
  const rate = Number(value.ratePerSqft) || 0;
  const terms = value.terms
    .split("\n")
    .map((t) => t.trim())
    .filter(Boolean);

  const items = SAMPLE.items.map((r) => ({
    name: r.name,
    rate,
    amount: r.sqft * rate,
  }));
  const subtotal = items.reduce((sum, i) => sum + i.amount, 0);
  const discount = SAMPLE.discount_percent;
  const discounted = Math.round(subtotal * (1 - discount / 100));
  const gstAmount = Math.round(discounted * 0.18);
  const total = discounted + gstAmount;
  const advance = Math.round(total * 0.4);
  const balance = Math.max(total - advance, 0);

  const footer =
    [value.website.trim(), value.phone.trim(), value.address.trim()]
      .filter(Boolean)
      .join(" · ") || company;

  // Measure the sidebar width and the real page stack so the scaled preview
  // always fits flush, with no clipped edge and no collapsed/extra height.
  const frameRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.42);
  const [scaledHeight, setScaledHeight] = useState<number>(0);

  useEffect(() => {
    const frame = frameRef.current;
    const sheet = sheetRef.current;
    if (!frame || !sheet) return;

    const measure = () => {
      const available = frame.clientWidth;
      const natural = sheet.offsetWidth || 1;
      const next = available > 0 ? Math.min(available / natural, 1) : 0.42;
      setScale(next);
      setScaledHeight(sheet.offsetHeight * next);
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(frame);
    ro.observe(sheet);
    return () => ro.disconnect();
  }, []);


  return (
    <div className="space-y-3">
      <div>
        <p className="eyebrow">Live preview</p>
        <h3 className="mt-1 text-sm font-semibold">Exactly how the quotation prints</h3>
        <p className="text-muted-foreground mt-1 text-xs">
          Same three A4 pages as the print/PDF document. Figures are sample data; company
          details update as you type and nothing is saved yet.
        </p>
      </div>

      <div className="border-border bg-muted/40 overflow-hidden rounded-xl border p-4">
        {/* A4 pages rendered at real size, then scaled down to fit the sidebar. */}
        <div
          ref={frameRef}
          className="w-full overflow-hidden"
          style={{ height: scaledHeight ? `${scaledHeight}px` : undefined }}
        >
          <div
            ref={sheetRef}
            className="origin-top-left"
            style={{ transform: `scale(${scale})`, width: "210mm" }}
          >

            {/* Page 1 — cover */}
            <Page>
              <Watermark mark={mark} />
              <Brand subtitle="Quotation" company={company} mark={mark} tagline={tagline} />
              <div className="relative mt-16">
                <p className="text-[11px] tracking-[0.3em] text-[#c8a06a] uppercase">
                  Design proposal
                </p>
                <h1 className="mt-4 text-[42px] leading-[1.05] font-semibold">
                  Quotation
                  <br />
                  {SAMPLE.quote_number}
                </h1>
                <p className="mt-4 max-w-[110mm] text-[13px] leading-relaxed text-[#5f584f]">
                  A detailed estimate for the interior scope discussed with you, including
                  the work schedule, pricing, payment terms and our standard conditions of
                  service.
                </p>

                <div className="mt-14 grid grid-cols-2 gap-x-12 gap-y-1">
                  <div>
                    <Row label="Prepared for" value={SAMPLE.customer_name} />
                    <Row label="Email" value={SAMPLE.customer_email} />
                    <Row label="Version" value={`v${SAMPLE.version}`} />
                    <Row label="Status" value={STATUS_LABEL[SAMPLE.status]!} />
                  </div>
                  <div>
                    <Row label="Issued on" value={fmtDate(SAMPLE.created_at)} />
                    <Row label="Carpet area" value={`${SAMPLE.area_sqft} sq. ft.`} />
                    <Row
                      label="Rate applied"
                      value={rate ? `${inr(rate)} / sq. ft.` : "—"}
                    />
                    <Row label="Valid for" value="15 days from issue" />
                  </div>
                </div>

                <div className="mt-16 rounded-xl border border-[#c8a06a]/50 bg-[#faf6f0] px-7 py-6">
                  <p className="text-[10.5px] tracking-[0.22em] text-[#8a7f72] uppercase">
                    Total project value
                  </p>
                  <p className="mt-1 text-[34px] font-semibold">{inr(total)}</p>
                  <p className="mt-1 text-[12px] text-[#5f584f]">
                    Advance payable to begin work · {inr(advance)}
                  </p>
                </div>
              </div>
              <p className="relative mt-auto pt-10 text-[10px] leading-relaxed tracking-[0.16em] text-[#8a7f72] uppercase">
                {footer}
                {value.gstin.trim() ? ` · GSTIN ${value.gstin.trim()}` : ""}
              </p>
            </Page>

            {/* Page 2 — scope & pricing */}
            <Page>
              <Brand
                subtitle="Scope & pricing"
                company={company}
                mark={mark}
                tagline={tagline}
              />
              <h2 className="mt-9 text-[20px] font-semibold">Work schedule</h2>
              <table className="mt-5 w-full border-collapse text-[12.5px]">
                <thead>
                  <tr className="bg-[#1c1a17] text-left text-[10px] tracking-[0.18em] text-[#e7d3b1] uppercase">
                    <th className="px-3 py-2.5 font-medium">#</th>
                    <th className="px-3 py-2.5 font-medium">Scope of work</th>
                    <th className="px-3 py-2.5 text-right font-medium">Rate / sq.ft.</th>
                    <th className="px-3 py-2.5 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item, i) => (
                    <tr
                      key={item.name}
                      className="border-b border-[#e4ddd2] align-top odd:bg-[#faf6f0]/70"
                    >
                      <td className="px-3 py-2.5 text-[#8a7f72]">
                        {String(i + 1).padStart(2, "0")}
                      </td>
                      <td className="px-3 py-2.5 font-medium">{item.name}</td>
                      <td className="px-3 py-2.5 text-right text-[#5f584f]">
                        {item.rate ? inr(item.rate) : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right font-medium">
                        {inr(item.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="mt-9 flex justify-end">
                <div className="w-[95mm] rounded-xl border border-[#e4ddd2] bg-[#faf6f0] px-6 py-5">
                  <Row label="Subtotal" value={inr(subtotal)} />
                  <Row label="Discount" value={`${discount}%`} />
                  <Row label="GST" value={inr(gstAmount)} />
                  <div className="mt-3 flex items-baseline justify-between border-t border-[#c8a06a]/50 pt-3">
                    <span className="text-[11px] tracking-[0.18em] uppercase">
                      Total payable
                    </span>
                    <span className="text-[19px] font-semibold">{inr(total)}</span>
                  </div>
                  <Row label="Advance now" value={inr(advance)} />
                  <Row label="Balance in stages" value={inr(balance)} />
                </div>
              </div>
            </Page>

            {/* Page 3 — payment, terms, sign-off */}
            <Page>
              <Brand
                subtitle="Payment & terms"
                company={company}
                mark={mark}
                tagline={tagline}
              />

              <h2 className="mt-9 text-[20px] font-semibold">Payment details</h2>
              <div className="mt-4 grid grid-cols-2 gap-8">
                <div className="rounded-xl border border-[#e4ddd2] px-6 py-5">
                  <p className="text-[10.5px] tracking-[0.2em] text-[#8a7f72] uppercase">
                    Bank transfer
                  </p>
                  <div className="mt-2">
                    <Row label="Account name" value={value.accountName.trim() || "—"} />
                    <Row label="Bank" value={value.bankName.trim() || "—"} />
                    <Row label="Account no." value={value.accountNumber.trim() || "—"} />
                    <Row label="IFSC" value={value.ifsc.trim() || "—"} />
                    <Row label="GSTIN" value={value.gstin.trim() || "—"} />
                  </div>
                </div>
                <div className="rounded-xl border border-[#e4ddd2] px-6 py-5">
                  <p className="text-[10.5px] tracking-[0.2em] text-[#8a7f72] uppercase">
                    UPI
                  </p>
                  <p className="mt-2 text-[13px] font-medium">
                    From the Payments tab
                  </p>
                  <div className="mt-3 flex h-[34mm] w-[34mm] items-center justify-center rounded-md border border-dashed border-[#e4ddd2] text-[10px] text-[#8a7f72]">
                    QR code
                  </div>
                  <p className="mt-3 text-[11px] leading-relaxed text-[#5f584f]">
                    After paying, share the screenshot on your quotation link so our
                    finance team can confirm it and start your project.
                  </p>
                </div>
              </div>

              <h2 className="mt-9 text-[20px] font-semibold">Terms &amp; conditions</h2>
              <ol className="mt-3 space-y-1.5 text-[11.5px] leading-relaxed text-[#5f584f]">
                {terms.map((term, i) => (
                  <li key={`${i}-${term.slice(0, 12)}`} className="flex gap-3">
                    <span className="text-[#c8a06a]">{String(i + 1).padStart(2, "0")}</span>
                    <span>{term}</span>
                  </li>
                ))}
              </ol>

              <div className="mt-auto grid grid-cols-2 gap-12 pt-12">
                <div>
                  <div className="h-[16mm] border-b border-[#1c1a17]" />
                  <p className="mt-2 text-[10.5px] tracking-[0.18em] text-[#8a7f72] uppercase">
                    For {company}
                  </p>
                </div>
                <div>
                  <div className="h-[16mm] border-b border-[#1c1a17]" />
                  <p className="mt-2 text-[10.5px] tracking-[0.18em] text-[#8a7f72] uppercase">
                    Accepted by {SAMPLE.customer_name}
                  </p>
                </div>
              </div>
              <p className="mt-6 text-center text-[10px] tracking-[0.16em] text-[#8a7f72] uppercase">
                {footer}
              </p>
            </Page>
          </div>
        </div>
      </div>
    </div>
  );
}
