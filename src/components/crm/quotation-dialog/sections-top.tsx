import { REQUIREMENTS } from "@/lib/enquiry-options";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GST_PERCENT, projectTypeLabel } from "@/lib/crm/types";
import { inr, CONSULTATION_SERVICE, SITE_SUPERVISION_PURPOSES, MAX_PAYMENT_PARTS, DRAWINGS_SERVICE, prefillLines, Row } from "@/components/crm/quotation-dialog/shared";
import type { QuotationForm } from "@/components/crm/quotation-dialog/use-quotation-form";

/** Lead details — read only, always straight from the lead record. */
export function LeadDetailsSection({ form }: { form: QuotationForm }) {
  const { lead } = form;
  return (
    <section className="bg-secondary/35 grid gap-3 rounded-xl p-4 sm:grid-cols-3">
      <Row label="Client" value={lead?.name ?? ""} />
      <Row label="Phone" value={lead?.phone ?? ""} />
      <Row label="Email" value={lead?.email ?? ""} />
      <Row
        label="Property type"
        value={projectTypeLabel(lead?.project_type ?? "other")}
      />
      <Row
        label="Location"
        value={[lead?.city, lead?.state].filter(Boolean).join(", ")}
      />
      <Row label="Area (sq. ft.)" value={lead?.area_sqft ? String(lead.area_sqft) : ""} />
      <div className="sm:col-span-2">
        <Row label="Address" value={lead?.address ?? ""} />
      </div>
      <Row label="Selected service" value={lead?.requirement ?? ""} />
    </section>
  );
}

/** Area × rate line. */
export function AreaLineSection({ form }: { form: QuotationForm }) {
  const { selectableServices, areaNumber, rateNumber, areaAmount, isSiteSupervision, isConsultation, isInterior, isDrawings, shownDeliverables, area, setArea, rate, setRate, serviceName, setServiceName, purpose, setPurpose, setLines, setPartsCount, setSchedule, setCustomPayments } = form;
  return (
    <section className="border-border space-y-3 rounded-xl border p-4">
      <p className="eyebrow">Area based line</p>
      <div className={`grid gap-3 ${isSiteSupervision ? "" : "sm:grid-cols-3"}`}>
        <div className="space-y-1.5">
          <Label htmlFor="quote-service">Service</Label>
          <select
            id="quote-service"
            value={serviceName}
          onChange={(e) => {
            setServiceName(e.target.value);
            setLines(prefillLines(e.target.value));
            // Purpose follows the service picked above — except Site
            // Supervision, whose purpose must be chosen from its own list.
            setPurpose(e.target.value === "Site Supervision" ? "" : e.target.value);
            // Site Supervision: 50% advance + 50% after visit.
            // Consultation Call: single advance payment.
            setPartsCount(
              e.target.value === "Site Supervision" ||
                e.target.value === DRAWINGS_SERVICE
                ? "2"
                : e.target.value === CONSULTATION_SERVICE
                  ? "1"
                  : String(MAX_PAYMENT_PARTS),
            );
            // Fresh milestone labels for the newly picked service.
            setSchedule([]);
            setCustomPayments(null);
          }}
            className="flex h-11 w-full rounded-lg border border-border bg-card px-3.5 py-1 text-base leading-6 tracking-[-0.002em] shadow-none transition-all duration-300 ease-out hover:border-foreground/20 focus-visible:outline-none focus-visible:border-primary/40 focus-visible:ring-4 focus-visible:ring-primary/10 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm"
          >
            {selectableServices.length === 0 && (
              <option value="">Select service</option>
            )}
            {selectableServices.map((s) => (
              <option key={s.id} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        {!isInterior && !isDrawings && (
          <div className="space-y-1.5">
            <Label htmlFor="quote-purpose">Purpose</Label>
            <select
              id="quote-purpose"
              required
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              className="flex h-11 w-full rounded-lg border border-border bg-card px-3.5 py-1 text-base leading-6 tracking-[-0.002em] shadow-none transition-all duration-300 ease-out hover:border-foreground/20 focus-visible:outline-none focus-visible:border-primary/40 focus-visible:ring-4 focus-visible:ring-primary/10 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm"
            >
              <option value="">Select purpose</option>
              {(isSiteSupervision
                ? SITE_SUPERVISION_PURPOSES
                : Array.from(new Set([...REQUIREMENTS, serviceName].filter(Boolean)))
              ).map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <p className="text-muted-foreground text-xs">
              Mandatory — pick one of the enquiry-form services.
            </p>
          </div>
        )}
        {!isSiteSupervision && !isConsultation && (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="quote-area">Area (sq. ft.)</Label>
              <Input
                id="quote-area"
                type="number"
                min={0}
                value={area}
                onChange={(e) => setArea(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="quote-rate">Rate (₹ / sq. ft.)</Label>
              <Input
                id="quote-rate"
                type="number"
                min={0}
                value={rate}
                onChange={(e) => setRate(e.target.value)}
              />
            </div>
          </>
        )}
      </div>
      {!isSiteSupervision && !isConsultation && (
        <p className="numeral text-sm">
          {isInterior && <span>Total design fee · </span>}
          {areaNumber} × {inr(rateNumber)} ={" "}
          <span className="font-semibold">{inr(areaAmount)}</span>
        </p>
      )}
      {shownDeliverables.length > 0 && (
        <div className="space-y-1.5">
          <p className="eyebrow">Deliverables</p>
          <ul className="text-muted-foreground grid list-disc gap-1 pl-5 text-sm sm:grid-cols-2">
            {shownDeliverables.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** Special requirement from the client — optional, tick to add. */
export function SpecialRequirementSection({ form }: { form: QuotationForm }) {
  const { specialReq, setSpecialReq, specialOn, setSpecialOn } = form;
  return (
    <section className="grid gap-3">
      <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={specialOn}
          onChange={(e) => setSpecialOn(e.target.checked)}
          className="size-4"
        />
        Special requirement (from client)
      </label>
      {specialOn && (
        <div className="space-y-1.5">
          <textarea
            id="quote-special"
            rows={3}
            value={specialReq}
            onChange={(e) => setSpecialReq(e.target.value)}
            placeholder="Anything the client specifically asked for — shows on the quotation"
            className="flex w-full rounded-lg border border-border bg-card px-3.5 py-2.5 text-base leading-6 tracking-[-0.002em] shadow-none transition-all duration-300 ease-out hover:border-foreground/20 focus-visible:outline-none focus-visible:border-primary/40 focus-visible:ring-4 focus-visible:ring-primary/10 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm"
          />
        </div>
      )}
    </section>
  );
}

export function GstSection({ form }: { form: QuotationForm }) {
  const { gst, setGst } = form;
  return (
    <div className="border-border space-y-3 rounded-md border p-3">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium">GST ({GST_PERCENT}%)</p>
          <p className="text-muted-foreground text-xs">
            {gst
              ? "On by default — added to the total"
              : "OFF — quotation manager ke approve karne ke baad hi customer ko jayegi"}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={gst}
          aria-label="GST"
          onClick={() => setGst(!gst)}
          className={`relative h-6 w-11 rounded-full transition-colors ${gst ? "bg-primary" : "bg-muted"}`}
        >
          <span
            className={`bg-background absolute top-0.5 size-5 rounded-full transition-all ${gst ? "left-[22px]" : "left-0.5"}`}
          />
        </button>
      </div>
    </div>
  );
}

/** Discount — revisions only. */
export function DiscountSection({ form }: { form: QuotationForm }) {
  const { isRevision, allowance, maxPercent, askApproval, discountPercent, setDiscountPercent, discountAmount, setDiscountAmount, revisionNote, setRevisionNote, approvalReason, setApprovalReason } = form;
  return (
    <>
      {isRevision && (
        <section className="border-border grid gap-3 rounded-xl border p-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="quote-discount">Discount % (max {maxPercent})</Label>
            <Input
              id="quote-discount"
              type="number"
              min={0}
              max={allowance && allowance.tier !== "super_admin" ? allowance.requestableUpTo : maxPercent}
              step="0.5"
              value={discountPercent}
              onChange={(e) => setDiscountPercent(e.target.value)}
            />
            <p className="text-muted-foreground text-xs">
              {allowance?.tier === "member"
                ? `Aapki limit ${allowance.ownCap}%. Isse zyada (max ${allowance.requestableUpTo}%) daaloge to quotation head ke paas jayegi — approve hote hi customer ko automatic chali jayegi.`
                : allowance?.tier === "head"
                  ? `Head limit ${allowance.ownCap}%.`
                  : "No limit for super admin."}
              {allowance?.approvedPercent
                ? ` Approved: ${allowance.approvedPercent}%.`
                : ""}
            </p>
          </div>
  
          <div className="space-y-1.5">
            <Label htmlFor="quote-discount-flat">Flat discount (₹)</Label>
            <Input
              id="quote-discount-flat"
              type="number"
              min={0}
              value={discountAmount}
              onChange={(e) => setDiscountAmount(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="quote-revision-note">What changed?</Label>
            <Input
              id="quote-revision-note"
              placeholder="Reduced modular scope…"
              value={revisionNote}
              onChange={(e) => setRevisionNote(e.target.value)}
              required
            />
          </div>
  
          {/* Need more than your own limit? Ask the head right here. */}
          {allowance && allowance.tier !== "super_admin" && (
            <div className="border-border bg-secondary/30 sm:col-span-3 space-y-2 rounded-lg border p-3">
              {allowance.pending ? (
                <p className="text-muted-foreground text-xs">
                  Your {allowance.pending.percent}% approval request is pending. The limit updates after the Head’s decision.
                </p>
              ) : (
                <>
                  <Label htmlFor="quote-approval-reason" className="text-xs">
                    Request a higher discount from the Head (maximum{" "}
                    {allowance.requestableUpTo}%)
                  </Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      id="quote-approval-reason"
                      className="min-w-[200px] flex-1"
                      placeholder="Reason — customer budget, competitor rate…"
                      value={approvalReason}
                      onChange={(e) => setApprovalReason(e.target.value)}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={
                        askApproval.isPending ||
                        !(Number(discountPercent) > allowance.ownCap)
                      }
                      onClick={() => askApproval.mutate(Number(discountPercent) || 0)}
                    >
                      {askApproval.isPending
                        ? "Sending…"
                        : `Request ${Number(discountPercent) || 0}% approval`}
                    </Button>
                  </div>
                  <p className="text-muted-foreground text-xs">
                    Enter a discount above your current limit, then submit the request.
                  </p>
                </>
              )}
            </div>
          )}
        </section>
  
      )}
    </>
  );
}
