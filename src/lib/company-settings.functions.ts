import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { type Json } from "@/integrations/supabase/types";

const saveSchema = z.object({
  ratePerSqft: z.number().min(1).max(100000),
  companyName: z.string().max(160).nullable().optional(),
  accountName: z.string().max(160).nullable().optional(),
  bankName: z.string().max(160).nullable().optional(),
  accountNumber: z.string().max(60).nullable().optional(),
  ifsc: z.string().max(30).nullable().optional(),
  gstin: z.string().max(30).nullable().optional(),
  address: z.string().max(400).nullable().optional(),
  phone: z.string().max(40).nullable().optional(),
  website: z.string().max(160).nullable().optional(),
  terms: z.array(z.string().max(600)).max(40),
});

/** Company pricing, bank/UPI details and terms used by every quotation. */
export const getQuotationSettings = createServerFn({ method: "POST" }).handler(
  async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { loadQuotationSettings } = await import("./company-settings.server");
    return loadQuotationSettings(supabaseAdmin);
  },
);

/** Super admin saves the company quotation settings. */
export const saveQuotationSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => saveSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "super_admin",
    });
    if (!isAdmin) throw new Error("Only the super admin can change these settings.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { BILLING_KEY, PRICING_KEY, TERMS_KEY, loadQuotationSettings } = await import(
      "./company-settings.server"
    );
    const now = new Date().toISOString();

    const rows = [
      { key: PRICING_KEY, value: { rate_per_sqft: data.ratePerSqft }, updated_at: now },
      {
        key: BILLING_KEY,
        value: {
          company_name: data.companyName || null,
          account_name: data.accountName || null,
          bank_name: data.bankName || null,
          account_number: data.accountNumber || null,
          ifsc: data.ifsc || null,
          gstin: data.gstin || null,
          address: data.address || null,
          phone: data.phone || null,
          website: data.website || null,
        },
        updated_at: now,
      },
      {
        key: TERMS_KEY,
        value: { terms: data.terms.map((t) => t.trim()).filter(Boolean) },
        updated_at: now,
      },
    ];

    const { error } = await supabaseAdmin.from("app_settings").upsert(rows);
    if (error) throw new Error(error.message);

    return loadQuotationSettings(supabaseAdmin);
  });

/** Super admin saves the terms & conditions for one service. */
export const saveServiceTerms = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ service: z.string().min(1).max(80), terms: z.array(z.string().max(600)).max(40) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "super_admin",
    });
    if (!isAdmin) throw new Error("Only the super admin can change these settings.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { SERVICE_TERMS_KEY } = await import("./company-settings.server");
    const { data: row } = await supabaseAdmin
      .from("app_settings")
      .select("value")
      .eq("key", SERVICE_TERMS_KEY)
      .maybeSingle();
    const value = jsonObjectOf(row?.value);
    value[data.service] = data.terms.map((t) => t.trim()).filter(Boolean);
    const { error } = await supabaseAdmin
      .from("app_settings")
      .upsert({ key: SERVICE_TERMS_KEY, value, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Super admin saves (or resets with null) the deliverables for one service. */
export const saveServiceDeliverables = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        service: z.string().min(1).max(80),
        items: z.array(z.string().max(300)).max(40).nullable(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "super_admin",
    });
    if (!isAdmin) throw new Error("Only the super admin can change these settings.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { SERVICE_DELIVERABLES_KEY } = await import("./company-settings.server");
    const { data: row } = await supabaseAdmin
      .from("app_settings")
      .select("value")
      .eq("key", SERVICE_DELIVERABLES_KEY)
      .maybeSingle();
    const value = jsonObjectOf(row?.value);
    if (data.items === null) delete value[data.service];
    else value[data.service] = data.items.map((t) => t.trim()).filter(Boolean);
    const { error } = await supabaseAdmin.from("app_settings").upsert({
      key: SERVICE_DELIVERABLES_KEY,
      value,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** A copy of a stored JSON object, or an empty one when the setting is not an object yet. */
function jsonObjectOf(stored: Json | undefined): { [key: string]: Json | undefined } {
  return stored && typeof stored === "object" && !Array.isArray(stored) ? { ...stored } : {};
}
