import { DEFAULT_RATE_PER_SQFT } from "@/lib/crm/types";
import { type DbClient } from "@/lib/db-client";
import { isString, listOf, recordOf, textOrNull } from "@/lib/checked";

const BUCKET = "payment-proofs";

export const BILLING_KEY = "company_billing";
export const TERMS_KEY = "quotation_terms";
export const PRICING_KEY = "quotation_pricing";
export const QR_KEY = "payment_qr";
export const SERVICE_TERMS_KEY = "service_terms";
export const SERVICE_DELIVERABLES_KEY = "service_deliverables";

export interface CompanyBilling {
  company_name: string | null;
  account_name: string | null;
  bank_name: string | null;
  account_number: string | null;
  ifsc: string | null;
  gstin: string | null;
  address: string | null;
  phone: string | null;
  website: string | null;
}

export interface QuotationSettings {
  ratePerSqft: number;
  upiId: string | null;
  instructions: string | null;
  qrUrl: string | null;
  billing: CompanyBilling;
  terms: string[];
  serviceTerms: Record<string, string[]>;
  serviceNames: Record<string, string>;
  serviceDeliverables: Record<string, string[]>;
}

/** The company's own terms — kept in settings, never invented per quotation. */
export const DEFAULT_TERMS = [
  "Financial Commitment: All payments and deposits represent dedicated resources and are considered final upon receipt.",
  "Work Continuity: Any outstanding invoices will result in a temporary pause of all project work until the account is brought current.",
  "Design Revisions: The project includes up to two (2) changes for colors and materials, after which any further revisions are chargeable.",
  "Scope of Work: Any services, items, or requests beyond the originally approved quotation will be billed as additional charges.",
  "Project Cancellation: In the event of early termination, all previously remitted funds are retained to cover the time and efforts already rendered.",
];

async function readKey(admin: DbClient, key: string): Promise<Record<string, unknown>> {
  const { data } = await admin
    .from("app_settings")
    .select("value")
    .eq("key", key)
    .maybeSingle();
  return recordOf(data?.value);
}

async function signedQr(admin: DbClient, path: string | null): Promise<string | null> {
  if (!path) return null;
  const { data } = await admin.storage.from(BUCKET).createSignedUrl(path, 60 * 60 * 6);
  return data?.signedUrl ?? null;
}

/** Everything the quotation UI, the PDF and the customer page need. */
export async function loadQuotationSettings(admin: DbClient): Promise<QuotationSettings> {
  const [qr, billing, terms, pricing, svcTerms, services, svcDel] = await Promise.all([
    readKey(admin, QR_KEY),
    readKey(admin, BILLING_KEY),
    readKey(admin, TERMS_KEY),
    readKey(admin, PRICING_KEY),
    readKey(admin, SERVICE_TERMS_KEY),
    admin.from("services").select("id, name"),
    readKey(admin, SERVICE_DELIVERABLES_KEY),
  ]);
  const serviceDeliverables: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(svcDel)) {
    if (Array.isArray(v)) serviceDeliverables[k] = v.filter(isString).filter((t) => t.trim());
  }

  const storedTerms = listOf(terms["terms"]).filter(isString);
  const serviceTerms: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(svcTerms)) {
    if (Array.isArray(v)) serviceTerms[k] = v.filter(isString).filter((t) => t.trim());
  }
  const serviceNames: Record<string, string> = {};
  for (const s of (services?.data ?? []) as { id: string; name: string }[]) serviceNames[s.id] = s.name;

  return {
    ratePerSqft: Number(pricing["rate_per_sqft"] ?? DEFAULT_RATE_PER_SQFT) || DEFAULT_RATE_PER_SQFT,
    upiId: textOrNull(qr["upi_id"]),
    instructions: textOrNull(qr["instructions"]),
    qrUrl: await signedQr(admin, textOrNull(qr["qr_path"])),
    billing: {
      company_name: textOrNull(billing["company_name"]),
      account_name: textOrNull(billing["account_name"]),
      bank_name: textOrNull(billing["bank_name"]),
      account_number: textOrNull(billing["account_number"]),
      ifsc: textOrNull(billing["ifsc"]),
      gstin: textOrNull(billing["gstin"]),
      address: textOrNull(billing["address"]),
      phone: textOrNull(billing["phone"]),
      website: textOrNull(billing["website"]),
    },
    terms: storedTerms.filter((t) => t.trim().length > 0).length
      ? storedTerms.filter((t) => t.trim().length > 0)
      : DEFAULT_TERMS,
    serviceTerms,
    serviceNames,
    serviceDeliverables,
  };
}
