import { paymentScheduleOf, quotationItemsOf } from "@/lib/json-shapes";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Check, Download, ImagePlus, MessageSquareText, Upload } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { isHostingerBackend } from '@/lib/crm/backend';
import { HostingerPublicQuotation } from '@/components/crm/HostingerPublicQuotation';
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { BRAND_NAME } from "@/lib/brand";
import { getQuotationSettings } from "@/lib/company-settings.functions";
import { termsForQuotation } from "@/lib/service-terms";
import { deliverablesForItems } from "@/lib/service-deliverables";
import { getPublicQuotation, respondToQuotation } from "@/lib/quotations.functions";
import { getMyPaymentRequest, getPaymentSettings, submitPaymentRequest } from "@/lib/finance.functions";
import { toNumber, toText } from "@/lib/checked";
import { inr, fmtDate, PublicShell, REQUEST_STATUS, StatusPill } from "@/components/crm/public-quotation-parts";
export const Route = createFileRoute("/q/$token")({
  head: () => ({
    meta: [
      { title: "Your quotation — Interior Home Expert" },
      {
        name: "description",
        content:
          "Review your interior design quotation, approve it and pay the advance to start work.",
      },
      { property: "og:title", content: "Your quotation — Interior Home Expert" },
      {
        property: "og:description",
        content:
          "Review your interior design quotation, approve it and pay the advance to start work.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: QuotationPage,
  errorComponent: () => (
    <PublicShell>
      <div className="panel p-10 text-center">
        <p className="eyebrow">Interior Home Expert</p>
        <h1 className="mt-2 text-2xl font-semibold">Quotation unavailable</h1>
        <p className="text-muted-foreground mt-2 text-sm">
          This link is not valid any more. Please ask your designer for a fresh one.
        </p>
      </div>
    </PublicShell>
  ),
  notFoundComponent: () => (
    <PublicShell>
      <div className="panel p-10 text-center">
        <p className="eyebrow">Interior Home Expert</p>
        <h1 className="mt-2 text-2xl font-semibold">Not found</h1>
      </div>
    </PublicShell>
  ),
});

function QuotationPage() {
 const { token } = Route.useParams();
 return isHostingerBackend ? <HostingerPublicQuotation token={token} /> : <PublicQuotationPage />;
}

function PublicQuotationPage() {
  const { token } = Route.useParams();
  const qc = useQueryClient();
  const [remark, setRemark] = useState("");
  const [denying, setDenying] = useState(false);
  const [mode, setMode] = useState<"online" | "cash" | null>(null);
  const [note, setNote] = useState("");
  const [proof, setProof] = useState<{
    base64: string;
    contentType: string;
    fileName?: string;
  } | null>(null);

  const load = useServerFn(getPublicQuotation);
  const respond = useServerFn(respondToQuotation);
  const loadSettings = useServerFn(getPaymentSettings);
  const loadMyRequest = useServerFn(getMyPaymentRequest);
  const submitRequest = useServerFn(submitPaymentRequest);
  const loadCompany = useServerFn(getQuotationSettings);

  // Guard obviously malformed links so the validator never throws into the
  // error boundary (which renders a blank screen).
  const tokenLooksValid = token.trim().length >= 10;

  const quotation = useQuery({
    queryKey: ["public-quotation", token],
    queryFn: () => load({ data: { token } }),
    enabled: tokenLooksValid,
    retry: false,
  });

  const settings = useQuery({
    queryKey: ["payment-settings-public"],
    queryFn: () => loadSettings({}),
    enabled: tokenLooksValid,
    retry: false,
  });

  const company = useQuery({
    queryKey: ["quotation-company"],
    queryFn: () => loadCompany({}),
    retry: false,
  });

  const myRequest = useQuery({
    queryKey: ["my-payment-request", token],
    queryFn: () => loadMyRequest({ data: { token } }),
    enabled: tokenLooksValid,
    retry: false,
  });

  const openRequest =
    myRequest.data?.status === "pending" || myRequest.data?.status === "assigned";

  const respondMutation = useMutation({
    mutationFn: (decision: "approve" | "deny") =>
      respond({ data: { token, decision, remark: remark.trim() || null } }),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["public-quotation", token] });
      toast.success(
        res.status === "approved"
          ? "Thank you! Please pay the advance to start work."
          : "Thanks for the feedback — your designer will get back to you.",
      );
      setDenying(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const submitMutation = useMutation({
    mutationFn: (method: "online" | "cash") =>
      submitRequest({
        data: {
          token,
          method,
          note: note.trim() || null,
          proof: method === "online" ? proof : null,
        },
      }),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["my-payment-request", token] });
      setProof(null);
      setNote("");
      setMode(null);
      toast.success(
        res.method === "cash"
          ? "Request raised — our finance team will reach out."
          : "Screenshot received — our finance team is verifying your payment.",
      );
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function onProofFile(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.addEventListener("load", () =>
      setProof({
        base64: toText(reader.result),
        contentType: file.type || "image/png",
        fileName: file.name.slice(0, 160),
      }),
    );
    reader.readAsDataURL(file);
  }


  if (tokenLooksValid && quotation.isLoading) {
    return (
      <PublicShell>
        <div className="panel text-muted-foreground p-10 text-sm">
          Loading quotation…
        </div>
      </PublicShell>
    );
  }

  const q = tokenLooksValid && !quotation.isError ? quotation.data : null;
  if (!q) {

    return (
      <PublicShell>
        <div className="panel p-10 text-center">
          <p className="eyebrow">Interior Home Expert</p>
          <h1 className="mt-2 text-2xl font-semibold">Link not valid</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            This quotation link is not valid.
          </p>
        </div>
      </PublicShell>
    );
  }

  const items = quotationItemsOf(q.items);
  const billing = company.data?.billing;
  const companyName = billing?.company_name || BRAND_NAME;
  const terms = company.data ? termsForQuotation(company.data, items, q.purpose) : [];
  const deliverables = deliverablesForItems(items, company.data?.serviceNames, company.data?.serviceDeliverables);
  const balance = Math.max(toNumber(q.total_amount ?? 0) - toNumber(q.advance_amount ?? 0), 0);
  const paymentSchedule = paymentScheduleOf(q.payment_schedule)
    .filter((stage) => stage.stage && toNumber(stage.amount) >= 0);
  const serviceName = q.purpose === "Execution"
    ? "Execution Quotation"
    : items[0]?.name === "Site Visit"
    ? "Site Supervision"
    : items[0]?.name || q.purpose || "Professional Services";

  return (
    <PublicShell>
      <article className="overflow-hidden rounded-lg border border-border bg-card shadow-float">
        <header className="px-5 pb-6 pt-7 sm:px-10 sm:pb-8 sm:pt-10">
          <div className="flex items-start justify-between gap-6">
            <img src="/logo.png" alt={companyName} className="h-14 w-auto max-w-[58%] object-contain object-left sm:h-[4.5rem]" />
            <div className="min-w-0 text-right">
              <StatusPill status={q.status} />
              <h1 className="mt-4 text-2xl font-semibold text-foreground sm:text-3xl">Quotation</h1>
              <p className="mt-1.5 text-xs font-semibold text-primary sm:text-sm">{serviceName}</p>
            </div>
          </div>

          <div className="mt-9 grid gap-6 border-y border-border bg-secondary/40 px-4 py-5 text-sm sm:grid-cols-2 sm:px-5">
            <div>
              <p className="text-[0.6875rem] font-semibold uppercase text-muted-foreground">Billed to</p>
              <p className="mt-2 text-base font-semibold text-foreground">{q.customer_name}</p>
              {q.customer_email ? <p className="mt-0.5 text-muted-foreground">{q.customer_email}</p> : null}
              {q.customer_phone ? <p className="mt-0.5 text-muted-foreground">{q.customer_phone}</p> : null}
              {q.customer_address ? <p className="mt-0.5 max-w-sm text-muted-foreground">{q.customer_address}</p> : null}
            </div>
            <div className="sm:text-right">
              <p className="text-[0.6875rem] font-semibold uppercase text-muted-foreground">Billed from</p>
              <p className="mt-2 text-base font-semibold text-foreground">{companyName}</p>
              {billing?.phone ? <p className="mt-0.5 text-muted-foreground">{billing.phone}</p> : null}
              {billing?.address ? <p className="text-muted-foreground">{billing.address}</p> : null}
              {billing?.website ? <p className="text-muted-foreground">{billing.website}</p> : null}
              {q.gst_enabled && billing?.gstin ? <p className="mt-1 font-medium text-foreground">GSTIN: {billing.gstin}</p> : null}
            </div>
          </div>

          <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-[0.6875rem] font-semibold uppercase text-muted-foreground">Quotation number</p>
              <p className="mt-1 font-mono text-lg font-semibold text-primary sm:text-xl">{q.quote_number}</p>
            </div>
            <div className="space-y-0.5 text-sm text-muted-foreground sm:text-right">
              <p>Issued {fmtDate(q.sent_at ?? q.created_at)}</p>
              {(q.version ?? 1) > 1 ? <p>V{q.version}</p> : null}
            </div>
          </div>
        </header>
        <div className="flex justify-end border-b border-border px-5 py-3 sm:px-10">
          <a href={`/q/${token}/print`} className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground print:hidden">
            <Download className="size-4" /> Download PDF
          </a>
        </div>

        <section className="px-5 py-7 sm:px-10 sm:py-8">
          <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] border-collapse text-sm">
            <thead>
              <tr className="border-b-2 border-foreground/80 text-left text-[0.6875rem] font-semibold uppercase text-muted-foreground">
                <th className="px-3 py-3 font-semibold">#</th>
                <th className="px-3 py-3 font-semibold">Service / Deliverable</th>
                <th className="px-3 py-3 text-center font-semibold">Qty</th>
                <th className="px-3 py-3 text-right font-semibold">Rate</th>
                <th className="px-3 py-3 text-right font-semibold">Price (INR)</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, i) => (
                <tr key={`${item.name}-${i}`}>
                  <td className="border-b border-border px-3 py-5 align-top text-muted-foreground">{i + 1}</td>
                  <td className="border-b border-border px-3 py-5 align-top">
                    <p className="font-semibold">{item.name}</p>
                    {item.description && /km charges/i.test(item.description) ? (
                      <div className="mt-2 inline-block border border-border bg-secondary/40 px-3 py-2">
                        <p className="text-primary text-[10px] font-semibold uppercase tracking-[0.14em]">
                          Visit &amp; convenience charges
                        </p>
                        <div className="mt-1 space-y-0.5">
                          {item.description
                            .split("·")
                            .map((p) => p.trim())
                            .filter(Boolean)
                            .map((p, j) => (
                              <p key={j} className="text-foreground text-[12px] font-medium">
                                {p}
                              </p>
                            ))}
                        </div>
                      </div>
                    ) : null}
                  </td>
                  <td className="numeral border-b border-border px-3 py-5 text-center align-top">{item.quantity || 1}</td>
                  <td className="numeral border-b border-border px-3 py-5 text-right align-top">{item.rate ? inr(item.rate) : "—"}</td>
                  <td className="numeral border-b border-border px-3 py-5 text-right align-top font-semibold">{inr(item.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <div className="mt-4 ml-auto w-full max-w-xs space-y-1.5 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span className="numeral">{inr(toNumber(q.subtotal ?? 0))}</span></div>
            {toNumber(q.discount_amount ?? 0) > 0 ? (
              <div className="flex justify-between"><span className="text-muted-foreground">Discount</span><span className="numeral">− {inr(toNumber(q.discount_amount))}</span></div>
            ) : null}
            {q.gst_enabled ? (
              <div className="flex justify-between"><span className="text-muted-foreground">GST ({toNumber(q.tax_percent ?? 18)}%)</span><span className="numeral">{inr(toNumber(q.gst_amount ?? 0))}</span></div>
            ) : null}
            <div className="flex justify-between border-t-2 border-foreground/80 pt-2 font-semibold"><span>Total{q.gst_enabled ? " (incl. GST)" : ""}</span><span className="numeral">{inr(toNumber(q.total_amount ?? 0))}</span></div>
          </div>
          {deliverables.length > 0 && (
            <div className="mt-5">
              <p className="text-[0.6875rem] font-semibold uppercase text-muted-foreground">Deliverables</p>
              <ol className="mt-2 grid list-decimal gap-1 pl-5 text-sm sm:grid-cols-2">
                {deliverables.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ol>
            </div>
          )}
        </section>
        {q.purpose || q.special_requirements ? (
          <div className="border-t border-border bg-secondary/30 px-5 py-4 text-sm sm:px-10">
            {q.purpose ? (
              <p>
                <span className="text-foreground font-medium">Purpose:</span>{" "}
                <span className="text-muted-foreground">{q.purpose}</span>
              </p>
            ) : null}
            {q.special_requirements ? (
              <p className={q.purpose ? "mt-1" : undefined}>
                <span className="text-foreground font-medium">
                  Special requirement (from client):
                </span>{" "}
                <span className="text-muted-foreground whitespace-pre-line">
                  {q.special_requirements}
                </span>
              </p>
            ) : null}
          </div>
        ) : null}

        {q.notes ? (
          <p className="text-muted-foreground border-t border-border px-5 py-4 text-sm leading-relaxed sm:px-8">
            {q.notes}
          </p>
        ) : null}
        <section className="grid gap-8 border-t border-border px-5 py-7 sm:grid-cols-2 sm:px-10">
          <div>
            <h2 className="text-base font-semibold text-foreground">Payment terms</h2>
            <div className="mt-3 space-y-2">
              {(paymentSchedule.length ? paymentSchedule : [
                { stage: "Advance to start work", amount: toNumber(q.advance_amount) },
                ...(balance > 0 ? [{ stage: "Balance on completion", amount: balance }] : []),
              ]).map((stage, index) => (
                <div key={`${stage.stage}-${index}`} className="flex items-baseline justify-between gap-4 border-b border-border pb-2 text-sm last:border-0">
                  <span className="text-muted-foreground">{stage.stage}</span>
                  <span className="numeral font-semibold">{inr(stage.amount)}</span>
                </div>
              ))}
            </div>
          </div>
          {billing ? (
            <div>
              <h2 className="text-base font-semibold text-foreground">Payment details</h2>
              <dl className="mt-3 space-y-1.5 text-sm">
                {[{ label: "Account name", value: billing.account_name }, { label: "Bank", value: billing.bank_name }, { label: "Account number", value: billing.account_number }, { label: "IFSC", value: billing.ifsc }, { label: "UPI", value: settings.data?.upiId }]
                  .filter(({ value }) => Boolean(value))
                  .map(({ label, value }) => (
                    <div key={label} className="flex justify-between gap-4">
                      <dt className="text-muted-foreground">{label}</dt><dd className="numeral text-right font-medium">{value}</dd>
                    </div>
                  ))}
              </dl>
            </div>
          ) : null}
        </section>

        {q.status === "sent" && (
          <section className="flex flex-col gap-5 bg-quote-navy px-5 py-6 text-quote-paper print:hidden sm:flex-row sm:items-center sm:justify-between sm:px-10">
            <div>
              <p className="text-sm font-semibold">Ready to begin your project?</p>
              <p className="mt-1 text-xs text-quote-paper/70">Review the details above, then approve or request a change.</p>
            </div>
            {denying ? (
              <div className="w-full space-y-3 sm:max-w-md">
                <Textarea
                  rows={3}
                  placeholder="Tell us what needs to change"
                  value={remark}
                  onChange={(e) => setRemark(e.target.value)}
                  className="bg-card text-foreground"
                />
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="ghost" className="text-quote-paper hover:bg-quote-paper/10 hover:text-quote-paper" onClick={() => setDenying(false)}>Cancel</Button>
                  <Button variant="destructive" disabled={respondMutation.isPending} onClick={() => respondMutation.mutate("deny")}>Send feedback</Button>
                </div>
              </div>
            ) : (
              <div className="flex w-full flex-col-reverse gap-2 sm:w-auto sm:flex-row">
                <Button variant="ghost" className="text-quote-paper/80 hover:bg-quote-paper/10 hover:text-quote-paper" onClick={() => setDenying(true)}>
                  <MessageSquareText className="size-4" /> Request changes
                </Button>
                <Button size="lg" className="bg-quote-gold px-8 font-semibold text-quote-navy shadow-raised hover:bg-quote-gold/90" disabled={respondMutation.isPending} onClick={() => respondMutation.mutate("approve")}>
                  <Check className="size-4" /> {respondMutation.isPending ? "Approving…" : "Approve quotation"}
                </Button>
              </div>
            )}
          </section>
        )}
      </article>

      {q.status === "approved" && (
        <section className="panel mt-6 space-y-5 p-6 print:hidden">
          <div>
            <p className="eyebrow">Next step</p>
            <h2 className="text-xl font-semibold">Pay the advance</h2>
            <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
              Pay {inr(q.advance_amount)} to confirm your project. Our finance team
              verifies every payment before work starts, and your portal login is
              emailed to you right after.
            </p>
          </div>

          {openRequest ? (
            <div className="bg-secondary/40 hairline space-y-1 rounded-lg border p-4 text-sm">
              <p className="font-semibold">
                {myRequest.data?.method === "cash"
                  ? "Other payment request raised"
                  : "Payment screenshot submitted"}
              </p>
              <p className="text-muted-foreground">
                {REQUEST_STATUS[myRequest.data?.status ?? "pending"]}
              </p>
            </div>
          ) : (
            <>
              {myRequest.data?.status === "rejected" ? (
                <div className="hairline rounded-lg border p-4 text-sm">
                  <p className="font-semibold">Your last payment could not be verified</p>
                  <p className="text-muted-foreground">
                    {myRequest.data.notes || "Please try again or contact your designer."}
                  </p>
                </div>
              ) : null}

              <div className="flex flex-wrap gap-2">
                <Button
                  variant={mode === "online" ? "default" : "outline"}
                  onClick={() => setMode("online")}
                >
                  Pay online (QR + screenshot upload)
                </Button>
                <Button
                  variant={mode === "cash" ? "default" : "outline"}
                  onClick={() => setMode("cash")}
                >
                  Pay other option (raise request)
                </Button>
              </div>

              {mode === "online" && (
                <div className="space-y-4">
                  {settings.data?.qrUrl ? (
                    <figure className="hairline w-fit rounded-xl border p-3">
                      <img
                        src={settings.data.qrUrl}
                        alt="Scan this QR code to pay the advance"
                        className="max-w-[220px] rounded-lg"
                      />
                      <figcaption className="text-muted-foreground mt-2 text-xs">
                        Scan with any UPI app
                      </figcaption>
                    </figure>
                  ) : (
                    <p className="hairline rounded-lg border p-3 text-sm">
                      A payment QR has not been uploaded yet — please use the bank details
                      below or contact your designer.
                    </p>
                  )}
                  {settings.data?.upiId ? (
                    <p className="text-sm">
                      UPI id: <span className="numeral">{settings.data.upiId}</span>
                    </p>
                  ) : null}
                  {billing?.account_number ? (
                    <div className="hairline rounded-lg border p-3 text-sm">
                      <p className="eyebrow">Bank transfer</p>
                      <dl className="mt-2 space-y-1">
                        {(
                          [
                            ["Account name", billing.account_name],
                            ["Bank", billing.bank_name],
                            ["Account number", billing.account_number],
                            ["IFSC", billing.ifsc],
                          ] as [string, string | null | undefined][]
                        )
                          .filter(([, v]) => Boolean(v))
                          .map(([k, v]) => (
                            <div key={k} className="flex justify-between gap-4">
                              <dt className="text-muted-foreground">{k}</dt>
                              <dd className="numeral">{v}</dd>
                            </div>
                          ))}
                      </dl>
                    </div>
                  ) : null}
                  <p className="text-muted-foreground text-sm leading-relaxed">
                    {settings.data?.instructions ||
                      "Scan the QR or use the UPI id above, pay the advance, then upload the payment screenshot below."}
                  </p>

                  <div className="space-y-3">
                    <div>
                      <p className="text-base font-semibold text-foreground">Upload payment screenshot</p>
                      <p className="text-muted-foreground mt-1 text-xs">Required for payment verification · PNG or JPG</p>
                    </div>
                    <input
                      id="proof"
                      type="file"
                      accept="image/png,image/jpeg"
                      className="sr-only"
                      onChange={(e) => onProofFile(e.target.files?.[0])}
                    />
                    <label
                      htmlFor="proof"
                      className="border-border bg-secondary/30 hover:border-primary/50 hover:bg-secondary/60 flex min-h-32 cursor-pointer flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed px-5 py-6 text-center transition-colors"
                    >
                      {proof ? (
                        <>
                          <span className="bg-primary/10 text-primary flex size-11 items-center justify-center rounded-full"><Check className="size-5" /></span>
                          <span>
                            <span className="block max-w-full break-all text-sm font-semibold">{proof.fileName}</span>
                            <span className="text-muted-foreground mt-1 block text-xs">Tap to choose a different screenshot</span>
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="bg-primary/10 text-primary flex size-11 items-center justify-center rounded-full"><ImagePlus className="size-5" /></span>
                          <span>
                            <span className="block text-sm font-semibold">Choose payment screenshot</span>
                            <span className="text-muted-foreground mt-1 block text-xs">Tap here to upload from your phone or computer</span>
                          </span>
                        </>
                      )}
                    </label>
                  </div>
                  <Textarea
                    rows={2}
                    placeholder="Reference number or a note for our finance team (optional)"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                  <Button
                    size="lg"
                    className="w-full sm:w-auto"
                    disabled={submitMutation.isPending || !proof}
                    onClick={() => submitMutation.mutate("online")}
                  >
                    <Upload className="size-4" />
                    {submitMutation.isPending ? "Submitting…" : "Submit payment screenshot"}
                  </Button>
                </div>
              )}

              {mode === "cash" && (
                <div className="space-y-4">
                  <p className="text-muted-foreground text-sm leading-relaxed">
                    Raise a payment request with another option and our finance team will
                    contact you to collect {inr(q.advance_amount)} and confirm the receipt.
                  </p>
                  <Textarea
                    rows={2}
                    placeholder="Preferred time or place for collection (optional)"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                  <Button
                    disabled={submitMutation.isPending}
                    onClick={() => submitMutation.mutate("cash")}
                  >
                    {submitMutation.isPending ? "Submitting…" : "Raise request"}
                  </Button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {q.status === "denied" && (
        <section className="panel mt-6 p-6">
          <p className="eyebrow">Feedback received</p>
          <h2 className="mt-1 text-xl font-semibold">We&apos;re on it</h2>
          <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
            {q.customer_remark || "Your designer will revise this quotation."}
          </p>
        </section>
      )}

      {q.status === "paid" && (
        <section className="panel mt-6 p-6">
          <p className="eyebrow">Advance received</p>
          <h2 className="mt-1 text-xl font-semibold">Your project is live</h2>
          <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
            Check your inbox for portal login details.
          </p>
        </section>
      )}

      {terms.length > 0 && (
        <section className="mt-5 border border-border bg-card px-5 py-5 shadow-soft sm:px-8">
          <h2 className="text-xl font-semibold">Terms &amp; conditions</h2>
            <ol className="text-muted-foreground mt-3 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed">
              {terms.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ol>
        </section>
      )}

      <p className="text-muted-foreground mt-10 text-center text-xs">
        {[companyName, billing?.address, billing?.website].filter(Boolean).join(" · ")}
        <br />
        This quotation is confidential.
      </p>
    </PublicShell>
  );
}
