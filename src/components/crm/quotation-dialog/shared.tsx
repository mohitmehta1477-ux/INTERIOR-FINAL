import { type QuotationItem } from "@/lib/crm/types";

export const inr = (n: number) =>
  "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n || 0);

// Service-specific deliverables live in @/lib/service-deliverables.

// Additional items auto-prefilled when a service is picked (rates left blank
// for sales to fill; rows stay fully editable/removable).
export const SERVICE_PREFILL: Record<string, string[]> = {
  "Interior Designing Only": ["3D", "2D"],
  "Site Supervision": ["Site Visit"],
  "Consultation Call": ["Consultation Call"],
};

// Consultation Call is billed per call: no area line, no extra items, and a
// single advance payment.
export const CONSULTATION_SERVICE = "Consultation Call";

// Site Supervision quotations may only be logged against these purposes.
export const SITE_SUPERVISION_PURPOSES = [
  "Interior Designing Only",
  "Construction",
  "Renovation",
];

// Site-visit rows are priced per visit: fixed ₹20/km travel charge plus a
// separate visit charge, multiplied by the number of visits. Sales fills km,
// the visit charge and how many visits.
export const SITE_VISIT_KM_RATE = 20;

// Payment milestones: at most 4 parts; 3 parts → 40% advance, 4 parts → 30%.
export const MAX_PAYMENT_PARTS = 4;

// Interior Designing Only quotations carry fixed deliverable rows (no pricing
// inputs) and no purpose field.
export const INTERIOR_SERVICE = "Interior Designing Only";
// Checked interior deliverables share the area-based design fee equally.
export const INTERIOR_ITEM_OPTIONS = ["3D", "2D", "Front Elevation"];
export const FRONT_ELEVATION = "Front Elevation";

// Construction Drawings: no purpose field, the only additional item is a
// Front Elevation tick with just its price, and payment is fixed at 2 parts
// (50% advance + 50% balance) — only the milestone labels are editable.
export const DRAWINGS_SERVICE = "Construction Drawings";

export const prefillLines = (service: string): ManualLine[] =>
  (SERVICE_PREFILL[service] ?? []).map((name) => ({
    ...newLine(),
    name,
    ...(name.startsWith("Site Visit")
      ? { siteVisit: true as const, unit: "visit", km: "", visitCharge: "", visits: "1" }
      : name === CONSULTATION_SERVICE
        ? { unit: "call", quantity: "1" }
        : {}),
  }));

export interface QuotationFormValues {
  items: QuotationItem[];
  advanceAmount: number;
  advancePercent: number | null;
  advanceLabel: string | null;
  balanceLabel: string | null;
  notes: string | null;
  purpose: string | null;
  specialRequirements: string | null;
  areaSqft: number | null;
  ratePerSqft: number;
  apons: number;
  mrp: number;
  discountPercent: number;
  discountAmount: number;
  gstEnabled: boolean;
  gstReason?: string | null;
  validUntil: string | null;
  mode: "draft" | "send";
  reviseOf: string | null;
  revisionNote: string | null;
  paymentType: "total" | "parts";
  partsCount: number;
  paymentSchedule: { stage: string; amount: number }[];
}

/** The read-only lead card shown at the top of the dialog. */
export interface QuotationLead {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  project_type: string;
  city: string | null;
  state?: string | null;
  address?: string | null;
  area_sqft?: number | null;
  requirement?: string | null;
  notes?: string | null;
}

/** The previous version we are revising, when there is one. */
export interface ReviseSource {
  id: string;
  version: number;
  quote_number: string;
  items: QuotationItem[];
  apons: number;
  mrp: number;
  gst_enabled: boolean;
  advance_amount: number;
  rate_per_sqft: number;
  notes?: string | null;
  purpose?: string | null;
  special_requirements?: string | null;
  area_sqft?: number | null;
  parts_count?: number | null;
  payment_schedule?: { stage: string; amount: number }[] | null;
}

export interface ManualLine {
  key: string;
  name: string;
  description: string;
  quantity: string;
  unit: string;
  rate: string;
  /** Site-visit rows: priced as visits × (km × ₹20 (fixed) + visit charge). */
  siteVisit?: boolean;
  km?: string;
  visitCharge?: string;
  visits?: string;
}

export const siteVisitRate = (km: string, visitCharge: string) =>
  Math.round((Number(km) || 0) * SITE_VISIT_KM_RATE + (Number(visitCharge) || 0));

export const newLine = (): ManualLine => ({
  key: Math.random().toString(36).slice(2),
  name: "",
  description: "",
  quantity: "1",
  unit: "nos",
  rate: "",
});

export const lineAmount = (l: ManualLine) =>
  Math.round((Number(l.quantity) || 0) * (Number(l.rate) || 0));

export function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="eyebrow">{label}</p>
      <p className="mt-0.5 truncate text-sm font-medium">{value || "—"}</p>
    </div>
  );
}
