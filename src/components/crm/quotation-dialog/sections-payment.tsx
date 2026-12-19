import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { GST_PERCENT } from "@/lib/crm/types";
import { inr, MAX_PAYMENT_PARTS } from "@/components/crm/quotation-dialog/shared";
import type { QuotationForm } from "@/components/crm/quotation-dialog/use-quotation-form";

/** Totals. */
export function TotalsSection({ form }: { form: QuotationForm }) {
  const { totals, gst } = form;
  return (
    <dl className="bg-secondary/40 space-y-1 rounded-md p-3 text-sm">
      <div className="flex justify-between">
        <dt className="text-muted-foreground">Total</dt>
        <dd className="numeral">{inr(totals.lines)}</dd>
      </div>
      {totals.discount > 0 && (
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Discount</dt>
          <dd className="numeral">− {inr(totals.discount)}</dd>
        </div>
      )}
      {gst && (
        <div className="flex justify-between">
          <dt className="text-muted-foreground">GST {GST_PERCENT}%</dt>
          <dd className="numeral">{inr(totals.gst)}</dd>
        </div>
      )}
      <div className="border-border/70 flex justify-between border-t pt-1 font-semibold">
        <dt>Total</dt>
        <dd className="numeral">{inr(totals.total)}</dd>
      </div>
    </dl>
  );
}

/** Payment configurator. */
export function PaymentSection({ form }: { form: QuotationForm }) {
  const { advanceLabel, balanceLabel, isConsultation, isInterior, isDrawings, schedule, paymentTotal, paymentDifference, invalidPayments, advanceAmount, balanceAmount, partsCount, setPartsCount, setSchedule, customPayments, setCustomPayments } = form;
  return (
    <section className="border-border space-y-3 rounded-xl border p-4">
      <p className="eyebrow">Payment milestones</p>

      {!isConsultation && !isDrawings && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="quote-parts">Number of payment parts</Label>
            <Input
              id="quote-parts"
              type="number"
              min={1}
              max={MAX_PAYMENT_PARTS}
              value={partsCount}
              onChange={(e) => { setPartsCount(e.target.value); setCustomPayments(null); }}
            />
          </div>
        </div>
      )}

      <div className="space-y-2">
        {schedule.map((s, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-2">
            <Input
              aria-label={`Milestone ${i + 1} label`}
              value={s.stage}
              onChange={(e) =>
                setSchedule((prev) =>
                  (prev.length === schedule.length ? prev : schedule).map((p, idx) =>
                    idx === i ? { ...p, stage: e.target.value } : p,
                  ),
                )
              }
            />
            {isInterior ? <Input
              type="number"
              min={0}
              step="0.01"
              aria-label={`Milestone ${i + 1} amount`}
              value={customPayments?.length === schedule.length ? customPayments[i] ?? '' : s.amount}
              onChange={(e) => {
                const value = e.target.value;
                setCustomPayments((prev) => (prev?.length === schedule.length ? prev : schedule.map((stage) => String(stage.amount)))
                  .map((amount, index) => index === i ? value : amount));
              }}
            /> : <p className="bg-secondary/40 numeral rounded-md px-3 py-2 text-sm">
              {inr(s.amount)}
            </p>}
          </div>
        ))}
        {!isConsultation && !isDrawings && !isInterior && (
          <p className="text-muted-foreground text-xs">
            Maximum {MAX_PAYMENT_PARTS} parts. Amounts calculate automatically; labels can be changed.
          </p>
        )}
        {isInterior && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <p className={invalidPayments ? 'text-destructive' : 'text-muted-foreground'} role={invalidPayments ? 'alert' : undefined}>
            {invalidPayments ? (paymentDifference < 0 ? `Over total · ${inr(-paymentDifference)}` : `Remaining · ${inr(paymentDifference)}`) : `Milestones total · ${inr(paymentTotal / 100)}`}
          </p>
          <Button type="button" variant="ghost" size="sm" onClick={() => setCustomPayments(null)}>Reset amounts</Button>
        </div>}
        {isDrawings && (
          <p className="text-muted-foreground text-xs">
            Payment is fixed at two parts: 50% advance and 50% balance. Amounts calculate automatically; only labels can change.
          </p>
        )}
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <p className="bg-secondary/40 rounded-md px-3 py-2 text-sm">
          {schedule[0]?.stage || advanceLabel || "Advance"} ·{" "}
          <span className="numeral font-semibold">{inr(advanceAmount)}</span>
        </p>
        {schedule.length > 1 && (
          <p className="bg-secondary/40 rounded-md px-3 py-2 text-sm">
            {schedule[schedule.length - 1]?.stage || balanceLabel || "Balance"} ·{" "}
            <span className="numeral font-semibold">{inr(balanceAmount)}</span>
          </p>
        )}
      </div>
    </section>
  );
}

export function NotesSection({ form }: { form: QuotationForm }) {
  const { notes, setNotes } = form;
  return (
    <div className="space-y-1.5">
      <Label htmlFor="quote-notes">Notes for the customer</Label>
      <Textarea
        id="quote-notes"
        rows={3}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
      />
    </div>
  );
}

export function PreviewSection({ form }: { form: QuotationForm }) {
  const { items, totals, preview } = form;
  return (
    <>
      {preview && (
        <section className="border-border space-y-2 rounded-xl border p-4">
          <p className="eyebrow">Preview</p>
          <ul className="space-y-1 text-sm">
            {items.map((i, idx) => (
              <li key={`${i.name}-${idx}`} className="flex justify-between gap-3">
                <span className="min-w-0">
                  {i.name}
                  {i.quantity ? (
                    <span className="text-muted-foreground text-xs">
                      {" "}
                      · {i.quantity} {i.unit} × {inr(i.rate ?? 0)}
                    </span>
                  ) : null}
                </span>
                <span className="numeral">{inr(i.amount)}</span>
              </li>
            ))}
          </ul>
          <p className="numeral border-border/70 flex justify-between border-t pt-2 text-sm font-semibold">
            <span>Total</span>
            <span>{inr(totals.total)}</span>
          </p>
        </section>
      )}
    </>
  );
}
