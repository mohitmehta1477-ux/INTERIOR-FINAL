import { GST_PERCENT } from "@/lib/crm/types";
import { type DbClient } from "@/lib/db-client";
import { toNumber } from "@/lib/checked";

export interface ReceiptDocument {
  receipt_no: string;
  issued_on: string;
  paid_on: string | null;
  customer_name: string;
  customer_email: string | null;
  purpose: string;
  method: string;
  amount: number;
  gst_enabled: boolean;
  gst_percent: number;
  taxable_amount: number;
  gst_amount: number;
  quote_number: string | null;
  project_name: string | null;
  company: {
    name: string;
    address: string | null;
    phone: string | null;
    website: string | null;
    gstin: string | null;
  };
}

/** Indian financial year label for a date: April 2026 -> "2026-27". */
export function financialYear(at: Date): string {
  const ist = new Date(at.getTime() + 5.5 * 60 * 60 * 1000);
  const year = ist.getUTCFullYear();
  const start = ist.getUTCMonth() >= 3 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/**
 * Receipt numbers are derived from the payment itself, so the same payment
 * always prints the same number: RCPT/<financial year>/<payment reference>.
 */
export function receiptNumber(requestId: string, paidAt: Date): string {
  const ref = requestId.replace(/-/g, "").slice(0, 6).toUpperCase();
  return `RCPT/${financialYear(paidAt)}/${ref}`;
}

/** Builds the receipt for a confirmed payment request. Returns null otherwise. */
export async function buildReceipt(
  admin: DbClient,
  requestId: string,
): Promise<ReceiptDocument | null> {
  const { data: request } = await admin
    .from("payment_requests")
    .select(
      "id, amount, method, purpose, status, confirmed_at, created_at, customer_name, customer_email, quotation_id, project_id",
    )
    .eq("id", requestId)
    .maybeSingle();
  if (!request || request.status !== "confirmed") return null;

  const [{ data: quotation }, { data: project }] = await Promise.all([
    request.quotation_id
      ? admin
          .from("quotations")
          .select("quote_number, gst_enabled")
          .eq("id", request.quotation_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    request.project_id
      ? admin
          .from("projects")
          .select("name")
          .eq("id", request.project_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const { loadQuotationSettings } = await import("@/lib/company-settings.server");
  const settings = await loadQuotationSettings(admin);

  const amount = toNumber(request.amount ?? 0);
  // GST follows the quotation the payment belongs to: the collected amount is
  // GST-inclusive, so the taxable value is backed out of it.
  const gstEnabled = Boolean(quotation?.gst_enabled);
  const taxable = gstEnabled
    ? Math.round((amount / (1 + GST_PERCENT / 100)) * 100) / 100
    : amount;
  const gst = gstEnabled ? Math.round((amount - taxable) * 100) / 100 : 0;
  const paidAt = request.confirmed_at ?? request.created_at;

  return {
    receipt_no: receiptNumber(request.id, new Date(paidAt)),
    issued_on: new Date().toISOString(),
    paid_on: paidAt ?? null,
    customer_name: request.customer_name ?? "Customer",
    customer_email: request.customer_email ?? null,
    purpose: request.purpose ?? "advance",
    method: request.method ?? "online",
    amount,
    gst_enabled: gstEnabled,
    gst_percent: gstEnabled ? GST_PERCENT : 0,
    taxable_amount: taxable,
    gst_amount: gst,
    quote_number: quotation?.quote_number ?? null,
    project_name: project?.name ?? null,
    company: {
      name: settings.billing.company_name || "Interior Home Expert",
      address: settings.billing.address,
      phone: settings.billing.phone,
      website: settings.billing.website,
      gstin: settings.billing.gstin,
    },
  };
}
