import { REQUIREMENTS } from "./enquiry-options";

export const TERM_SERVICES = REQUIREMENTS as readonly string[];
/** Settings key for terms on execution quotations made after project handover. */
export const HANDOVER_TERMS = "Handover / Execution quotation";
export const TERM_SECTIONS = [...TERM_SERVICES, HANDOVER_TERMS] as readonly string[];

interface TermSource {
  terms: string[];
  serviceTerms?: Record<string, string[]>;
  serviceNames?: Record<string, string>;
}

/** Which of the 6 services a quotation belongs to, from its line items. */
export function quotationService(
  src: Pick<TermSource, "serviceNames">,
  items: { service_id?: string | null; name?: string }[],
): string | null {
  for (const it of items) {
    const n = it.service_id ? src.serviceNames?.[it.service_id] : undefined;
    if (n && TERM_SERVICES.includes(n)) return n;
  }
  for (const it of items) {
    if (it.name?.startsWith("Site Visit")) return "Site Supervision";
    if (it.name && TERM_SERVICES.includes(it.name)) return it.name;
  }
  return null;
}

/** Service-specific terms when set in Settings, else the general company terms. */
export function termsForQuotation(
  src: TermSource,
  items: { service_id?: string | null; name?: string }[],
  purpose?: string | null,
): string[] {
  if (purpose === "Execution") {
    const h = src.serviceTerms?.[HANDOVER_TERMS] ?? [];
    return h.length ? h : src.terms;
  }
  const svc = quotationService(src, items);
  const own = svc ? src.serviceTerms?.[svc] ?? [] : [];
  return own.length ? own : src.terms;
}
