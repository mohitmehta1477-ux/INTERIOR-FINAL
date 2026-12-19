/**
 * Readers for values stored in JSON columns. The database keeps these as free-form JSON, so
 * each reader takes only the fields its callers use and coerces them to the expected type.
 */
import { recordOf, recordsOf, textOr, textOrNull, toNumber } from "./checked";
import type { QuotationItem } from "./crm/types";

/** Name and amount of each quotation line, as emails and summaries show them. */
export function quotationLineAmounts(value: unknown): { name: string; amount: number }[] {
  return recordsOf(value).map((item) => ({
    name: textOr(item["name"], ""),
    amount: toNumber(item["amount"]),
  }));
}

/** Service and name of each quotation line, used to work out which service was sold. */
export function quotationItemRefs(value: unknown): { service_id: string | null; name: string }[] {
  return recordsOf(value).map((item) => ({
    service_id: textOrNull(item["service_id"]),
    name: textOr(item["name"], ""),
  }));
}

/** Payment parts saved with a quotation. */
export function paymentScheduleOf(value: unknown): { stage: string; amount: number }[] {
  return recordsOf(value).map((part) => ({
    stage: textOr(part["stage"], ""),
    amount: toNumber(part["amount"]),
  }));
}

/** The UPI / QR settings row. */
export function paymentQrSettings(value: unknown): {
  upi_id: string | null;
  instructions: string | null;
  qr_path: string | null;
} {
  const settings = recordOf(value);
  return {
    upi_id: textOrNull(settings["upi_id"]),
    instructions: textOrNull(settings["instructions"]),
    qr_path: textOrNull(settings["qr_path"]),
  };
}

/** Every field of a saved quotation line, as the quotation form writes it. */
export function quotationItemsOf(value: unknown): QuotationItem[] {
  return recordsOf(value).map((item) => {
    const description = item["description"];
    const kind = item["kind"];
    return {
      service_id: textOrNull(item["service_id"]),
      name: textOr(item["name"], ""),
      amount: toNumber(item["amount"]),
      ...(typeof item["rate"] === "number" ? { rate: item["rate"] } : {}),
      ...(typeof description === "string" || description === null ? { description } : {}),
      ...(typeof item["quantity"] === "number" ? { quantity: item["quantity"] } : {}),
      ...(typeof item["unit"] === "string" ? { unit: item["unit"] } : {}),
      ...(kind === "service" || kind === "manual" ? { kind } : {}),
    };
  });
}
