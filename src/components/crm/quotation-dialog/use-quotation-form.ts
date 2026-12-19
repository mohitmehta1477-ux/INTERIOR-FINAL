import { deliverablesFor, interiorDeliverables } from "@/lib/service-deliverables";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { getDiscountAllowance, requestDiscountApproval } from "@/lib/discounts.functions";
import { REQUIREMENTS } from "@/lib/enquiry-options";
import { getQuotationSettings } from "@/lib/company-settings.functions";
import { computeQuotationTotals, DEFAULT_RATE_PER_SQFT, MAX_DISCOUNT_PERCENT, projectTypeLabel, type QuotationItem } from "@/lib/crm/types";
import { db } from "@/lib/crm/db";
import { isHostingerBackend } from '@/lib/crm/backend';
import { hostingerQuotationSettings } from '@/lib/crm/adapter.hostinger';
import { splitInteriorDesignFee } from '@/lib/crm/interior-quotation';
import { inr, CONSULTATION_SERVICE, SITE_VISIT_KM_RATE, MAX_PAYMENT_PARTS, INTERIOR_SERVICE, INTERIOR_ITEM_OPTIONS, DRAWINGS_SERVICE, prefillLines, QuotationFormValues, QuotationLead, ReviseSource, ManualLine, siteVisitRate, lineAmount } from "@/components/crm/quotation-dialog/shared";

/** What the quotation form needs from its owner. */
export interface QuotationDialogProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  lead: QuotationLead | null;
  defaultRate?: number | undefined;
  revise: ReviseSource | null;
  saving: boolean;
  onSubmit: (values: QuotationFormValues) => void;
  /** Services not offered in this context (e.g. Construction/Renovation on the
   * lead desk — only the delivery team quotes those from inside a project). */
  hiddenServices?: string[] | undefined;
}

/** All state, lookups and sums behind the quotation form; the sections only draw it. */
/** The service a saved quotation was written for: interior and drawing quotations keep it as their purpose, others as their area line. */
function savedService(revise: ReviseSource | null): string {
  if (!revise) return "";
  if (revise.purpose === INTERIOR_SERVICE || revise.purpose === DRAWINGS_SERVICE) return revise.purpose;
  return revise.items.find((item) => item.kind === "service")?.name ?? "";
}

export function useQuotationForm({
  open,
  onOpenChange,
  lead,
  defaultRate,
  revise,
  saving,
  onSubmit,
  hiddenServices,
}: QuotationDialogProps) {
  const isRevision = revise !== null;
  const baseRate = revise?.rate_per_sqft ?? defaultRate ?? DEFAULT_RATE_PER_SQFT;

  const [area, setArea] = useState("");
  const [rate, setRate] = useState(String(baseRate));
  const [serviceName, setServiceName] = useState("");
  const [purpose, setPurpose] = useState("");
  const [specialReq, setSpecialReq] = useState("");
  const [specialOn, setSpecialOn] = useState(false);
  const [lines, setLines] = useState<ManualLine[]>([]);
  const [apons, setApons] = useState("0");
  const [mrp, setMrp] = useState("0");
  // GST is on by default; switching it off needs a request to the manager.
  const [gst, setGst] = useState(true);
  const [discountPercent, setDiscountPercent] = useState("0");
  const [discountAmount, setDiscountAmount] = useState("0");
  const [paymentType] = useState<"total" | "parts">("parts");
  const [partsCount, setPartsCount] = useState("4");
  const [editedSchedule, setSchedule] = useState<{ stage: string; amount: number }[]>([]);
  const [customPayments, setCustomPayments] = useState<string[] | null>(null);
  const advanceLabel = "Advance to start work";
  const balanceLabel = "Balance on completion";
  const [validUntil, setValidUntil] = useState("");
  const [notes, setNotes] = useState("");
  const [revisionNote, setRevisionNote] = useState("");
  const [preview, setPreview] = useState(false);
  const [approvalReason, setApprovalReason] = useState("");
  const getAllowance = useServerFn(getDiscountAllowance);
  const requestApproval = useServerFn(requestDiscountApproval);


  // How much this user may discount (executive 5%, head 10%, plus approvals).
  const allowanceQuery = useQuery({
    queryKey: ["discount-allowance", lead?.id],
    enabled: !isHostingerBackend && Boolean(lead?.id) && isRevision && open,
    queryFn: () => { if (!lead) throw new Error('Select a lead first.'); return getAllowance({ data: { leadId: lead.id } }); },
  });
  const allowance = allowanceQuery.data;
  const maxPercent = allowance?.maxPercent ?? MAX_DISCOUNT_PERCENT;
  const askApproval = useMutation({
    mutationFn: (percent: number) => {
      if (!lead || isHostingerBackend) throw new Error('Save the draft and request review from Quotations.');
      return requestApproval({
        data: {
          leadId: lead.id,
          quotationId: revise?.id ?? null,
          percent,
          reason: approvalReason || null,
        },
      });
    },
    onSuccess: () => {
      toast.success("Approval requested. The head has been notified.");
      void allowanceQuery.refetch();
    },
    onError: (e: Error) => toast.error(e.message),
  });



  const loadSettings = useServerFn(getQuotationSettings);
  const company = useQuery({
    queryKey: ["quotation-company"],
    queryFn: () => isHostingerBackend ? hostingerQuotationSettings() : loadSettings({}),
    enabled: open,
  });
  const services = useQuery({
    queryKey: ["services"],
    queryFn: () => db.listServices(),
    enabled: open,
  });
  const activeServices = (services.data ?? []).filter((s) => s.is_active);

  // All enquiry-form services are always offered — sales can pick any service
  // here, not just the ones the customer ticked on the form.
  const selectableServices = useMemo(
    () =>
      REQUIREMENTS.filter((name) => !(hiddenServices ?? []).includes(name)).map(
        (name) => ({
          id: activeServices.find((s) => s.name === name)?.id ?? `form:${name}`,
          name,
        }),
      ),
    [activeServices, hiddenServices],
  );

  useEffect(() => {
    if (!open) return;
    const a = revise?.area_sqft ?? lead?.area_sqft ?? 0;
    // A revision reopens on the service it was saved with, so its payment parts are not replaced by another service's fixed plan.
    const initialService =
      savedService(revise) || lead?.requirement || projectTypeLabel(lead?.project_type ?? "other");
    setArea(a ? String(a) : "");
    setRate(String(baseRate));
    setServiceName(initialService);
    setPurpose(
      revise?.purpose && revise.purpose !== "Site Supervision"
        ? revise.purpose
        : initialService === "Site Supervision"
          ? ""
          : initialService,
    );
    setSpecialReq(revise?.special_requirements ?? "");
    setSpecialOn(Boolean(revise?.special_requirements));
    setApons("0");
    setMrp(String(revise?.mrp ?? Math.round(a * baseRate)));
    setGst(revise?.gst_enabled ?? true);
    setDiscountPercent("0");
    setDiscountAmount("0");
    // payment parts always on — Total/Parts toggle removed
    // Site Supervision is always billed 50% advance + 50% after visit.
    setPartsCount(
      initialService === "Site Supervision" || initialService === DRAWINGS_SERVICE
        ? "2"
        : initialService === CONSULTATION_SERVICE
          ? "1"
          : String(revise?.parts_count ?? MAX_PAYMENT_PARTS),
    );
    setSchedule(revise?.payment_schedule ?? []);
    setCustomPayments(initialService === INTERIOR_SERVICE && revise?.payment_schedule?.length
      ? revise.payment_schedule.map((stage) => String(stage.amount)) : null);
    // advance/balance labels are fixed constants
    const till = new Date(Date.now() + 48 * 60 * 60 * 1000);
    setValidUntil(till.toISOString().slice(0, 10));
    setNotes(revise?.notes ?? "");
    setRevisionNote("");
    setPreview(false);
    if (revise) {
      setLines(
        revise.items
          .filter((i) => i.kind === "manual")
          .map((i) => ({
            key: Math.random().toString(36).slice(2),
            name: i.name,
            description: i.description ?? "",
            quantity: String(i.quantity ?? 1),
            unit: i.unit ?? "nos",
            rate: String(i.rate ?? i.amount ?? 0),
          })),
      );
    } else {
      const initialService =
        lead?.requirement || projectTypeLabel(lead?.project_type ?? "other");
      setLines(prefillLines(initialService));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, revise?.id, lead?.id]);

  // Company default rate may load after the dialog opens.
  useEffect(() => {
    if (open) setRate(String(baseRate));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseRate]);

  useEffect(() => {
    const names: string[] = selectableServices.map((s) => s.name);
    if (names.length && (!serviceName || !names.includes(serviceName))) {
      setServiceName(names[0]!);
    }
  }, [selectableServices, serviceName]);

  const areaNumber = Number(area) || 0;
  const rateNumber = Number(rate) || 0;
  const areaAmount = Math.round(areaNumber * rateNumber);
  // Site Supervision is priced per visit — no area × rate line for this service.
  const isSiteSupervision = serviceName === "Site Supervision";
  // Consultation Call is priced per call — no area × rate line here either.
  const isConsultation = serviceName === CONSULTATION_SERVICE;
  const areaLineActive = !isSiteSupervision && !isConsultation;
  // Interior Designing Only: fixed 3D/2D rows, no pricing inputs, no purpose.
  const isInterior = serviceName === INTERIOR_SERVICE;
  // Construction Drawings: no purpose, Front Elevation tick only, 2 payments.
  const isDrawings = serviceName === DRAWINGS_SERVICE;

  const items: QuotationItem[] = useMemo(() => {
    const all: QuotationItem[] = [];
    const matchedService = selectableServices.find((s) => s.name === serviceName);
    if (isInterior && lines.length > 0) {
      return splitInteriorDesignFee(
        areaAmount,
        lines.map((line) => line.name).filter((name) => INTERIOR_ITEM_OPTIONS.includes(name)),
        matchedService && !matchedService.id.startsWith('form:') ? matchedService.id : null,
      );
    }
    if (areaAmount > 0 && areaLineActive) {
      all.push({
        service_id: matchedService && !matchedService.id.startsWith("form:") ? matchedService.id : null,
        name: serviceName || "Interior work",
        amount: areaAmount,
        rate: rateNumber,
        quantity: areaNumber,
        unit: "sq. ft.",
        kind: "service",
      });
    }
    for (const l of lines) {
      if (!l.name.trim()) continue;
      all.push({
        service_id: null,
        name: l.name.trim(),
        amount: lineAmount(l),
        rate: Number(l.rate) || 0,
        quantity: Number(l.quantity) || 0,
        unit: l.unit || "nos",
        description: l.description.trim() || null,
        kind: "manual",
      });
    }
    return all;
  }, [areaAmount, areaNumber, rateNumber, serviceName, lines, selectableServices, areaLineActive, isInterior]);

  const baseDeliverables = deliverablesFor(serviceName, company.data?.serviceDeliverables);
  const shownDeliverables = isInterior
    ? interiorDeliverables(baseDeliverables, lines.map((l) => l.name))
    : baseDeliverables;

  const totals = computeQuotationTotals({
    items,
    apons: Number(apons) || 0,
    discountPercent: isRevision ? Number(discountPercent) || 0 : 0,
    discountAmount: isRevision ? Number(discountAmount) || 0 : 0,
    gstEnabled: gst,
  });

  // Consultation Call is always a single advance payment — no parts.
  const partsCountNumber = isConsultation
    ? 1
    : isDrawings
      ? 2
      : Math.max(1, Math.min(MAX_PAYMENT_PARTS, Number(partsCount) || 1));

  const makeSchedule = (count: number, total: number) => {
    if (count <= 1)
      return [
        {
          stage: isConsultation ? "Advance to start work" : "Total payment",
          amount: total,
        },
      ];
    const plans: Record<number, { stage: string; pct: number }[]> = {
      2: [
        { stage: "Advance to start work", pct: 50 },
        { stage: "After completion of 3D", pct: 50 },
      ],
      3: [
        { stage: "Advance to start work", pct: 33 },
        {
          stage: "After delivery of furniture layout, false ceiling drawing & electrical drawing",
          pct: 33,
        },
        { stage: "After completion of 3D", pct: 34 },
      ],
      4: [
        { stage: "Advance to start work", pct: 25 },
        {
          stage: "After delivery of furniture layout, false ceiling & electrical drawing",
          pct: 25,
        },
        { stage: "After delivery of 50% 3D", pct: 25 },
        { stage: "Final — after delivery of complete 3Ds", pct: 25 },
      ],
    };
    const plan = isDrawings
      ? [
          { stage: "Advance to start work", pct: 50 },
          { stage: "Balance on completion", pct: 50 },
        ]
      : plans[Math.min(count, 4)] ?? [];
    let used = 0;
    return plan.map((p, i) => {
      const amount =
        i === plan.length - 1 ? Math.max(0, total - used) : Math.round((total * p.pct) / 100);
      used += amount;
      return { stage: p.stage, amount };
    });
  };

  // Always render and submit a complete schedule, even immediately after a
  // service, amount or part-count change; custom labels survive amount changes.
  const calculatedSchedule = makeSchedule(partsCountNumber, totals.total);
  const schedule = calculatedSchedule.map((stage, index) => ({
    ...stage,
    amount: isInterior && customPayments?.length === calculatedSchedule.length
      ? Number(customPayments[index]) : stage.amount,
    stage: editedSchedule.length === calculatedSchedule.length
      ? editedSchedule[index]?.stage ?? stage.stage
      : stage.stage,
  }));
  const paymentTotal = schedule.reduce((sum, stage) => sum + Math.round(stage.amount * 100), 0);
  const paymentDifference = (Math.round(totals.total * 100) - paymentTotal) / 100;
  const invalidPayments = isInterior && (schedule.some((stage) => !Number.isFinite(stage.amount) || stage.amount < 0)
    || customPayments?.some((amount) => amount.trim() === '') || paymentDifference !== 0);

  const advanceAmount = schedule[0]?.amount ?? totals.total;
  const balanceAmount = Math.max(0, totals.total - advanceAmount);

  const move = (index: number, delta: number) =>
    setLines((prev) => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      const a = next[index]!;
      next[index] = next[target]!;
      next[target] = a;
      return next;
    });

  const patch = (key: string, field: keyof ManualLine, value: string) =>
    setLines((prev) =>
      prev.map((l) => (l.key === key ? { ...l, [field]: value } : l)),
    );

  /** Site-visit rows: sales fills km + visit charge + visits; rate is per-visit, total = visits × rate. */
  const patchSiteVisit = (
    key: string,
    field: "km" | "visitCharge" | "visits",
    value: string,
  ) =>
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, [field]: value };
        const km = Number(next.km) || 0;
        const travel = km * SITE_VISIT_KM_RATE;
        const visit = Number(next.visitCharge) || 0;
        const visits = Number(next.visits) || 0;
        const perVisit = siteVisitRate(next.km ?? "", next.visitCharge ?? "");
        next.rate = String(perVisit);
        next.quantity = String(visits);
        next.description = `Km charges: ${km} km × ₹${SITE_VISIT_KM_RATE} = ${inr(travel)} · Visit charge: ${inr(visit)} · ${visits} visit${visits === 1 ? "" : "s"} × ${inr(perVisit)} = ${inr(visits * perVisit)}`;
        return next;
      }),
    );

  // What still stops a save, in the order the form shows it; the first one is named and focused on Save.
  const missing: { message: string; focus: string }[] = [];
  if (items.length === 0) missing.push({ message: isInterior || isDrawings ? "Tick at least one item to quote." : "Enter the area and rate, or add at least one item.", focus: "quote-area" });
  if (!isInterior && !isDrawings && purpose.trim().length === 0) missing.push({ message: "Select the purpose.", focus: "quote-purpose" });
  if (isRevision && revisionNote.trim().length === 0) missing.push({ message: "Write what changed in this revision.", focus: "quote-revision-note" });
  if (invalidPayments) missing.push({ message: "Payment milestone amounts must add up to the quotation total.", focus: "quote-parts" });

  const submit = (mode: "draft" | "send") => {
    const first = missing[0];
    if (first) {
      toast.error(first.message);
      const target = document.getElementById(first.focus);
      target?.focus();
      return;
    }
    onSubmit({
      items,
      advanceAmount,
      advancePercent: null,
      advanceLabel: advanceLabel.trim() || null,
      balanceLabel: balanceLabel.trim() || null,
      notes: notes.trim() || null,
      // Keep the selected service with interior/drawing quotations even when
      // the Services table has no matching row to use as service_id.
      purpose: (isInterior || isDrawings ? serviceName : purpose.trim()) || null,
      specialRequirements: specialOn ? specialReq.trim() || null : null,
      areaSqft: areaNumber || null,
      ratePerSqft: rateNumber || DEFAULT_RATE_PER_SQFT,
      apons: Number(apons) || 0,
      mrp: Number(mrp) || 0,
      discountPercent: isRevision ? Number(discountPercent) || 0 : 0,
      discountAmount: isRevision ? Number(discountAmount) || 0 : 0,
      gstEnabled: gst,
      gstReason: null,
      validUntil: validUntil || null,
      mode,
      reviseOf: revise?.id ?? null,
      revisionNote: revisionNote.trim() || null,
      paymentType,
      partsCount: partsCountNumber,
      paymentSchedule: schedule,
    });
  };

  // Save stays clickable while details are missing, so pressing it can say what is needed.
  const blocked = saving;

  return {
    open,
    onOpenChange,
    lead,
    defaultRate,
    revise,
    saving,
    onSubmit,
    hiddenServices,
    isRevision,
    missing,
    baseRate,
    advanceLabel,
    balanceLabel,
    getAllowance,
    requestApproval,
    allowanceQuery,
    allowance,
    maxPercent,
    askApproval,
    loadSettings,
    company,
    services,
    activeServices,
    selectableServices,
    areaNumber,
    rateNumber,
    areaAmount,
    isSiteSupervision,
    isConsultation,
    areaLineActive,
    isInterior,
    isDrawings,
    items,
    baseDeliverables,
    shownDeliverables,
    totals,
    partsCountNumber,
    makeSchedule,
    calculatedSchedule,
    schedule,
    paymentTotal,
    paymentDifference,
    invalidPayments,
    advanceAmount,
    balanceAmount,
    move,
    patch,
    patchSiteVisit,
    submit,
    blocked,
    area,
    setArea,
    rate,
    setRate,
    serviceName,
    setServiceName,
    purpose,
    setPurpose,
    specialReq,
    setSpecialReq,
    specialOn,
    setSpecialOn,
    lines,
    setLines,
    apons,
    setApons,
    mrp,
    setMrp,
    gst,
    setGst,
    discountPercent,
    setDiscountPercent,
    discountAmount,
    setDiscountAmount,
    paymentType,
    partsCount,
    setPartsCount,
    editedSchedule,
    setSchedule,
    customPayments,
    setCustomPayments,
    validUntil,
    setValidUntil,
    notes,
    setNotes,
    revisionNote,
    setRevisionNote,
    preview,
    setPreview,
    approvalReason,
    setApprovalReason,
  };
}

export type QuotationForm = ReturnType<typeof useQuotationForm>;
