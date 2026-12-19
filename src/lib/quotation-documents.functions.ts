import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { paymentScheduleOf, quotationItemRefs, quotationItemsOf } from "@/lib/json-shapes";

const tokenSchema = z.object({ token: z.string().min(10) });

/** Full quotation document (public link) with company billing details and terms. */
export const getPublicQuotationDocument = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => tokenSchema.parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { loadQuotationSettings } = await import("./company-settings.server");

    const { data: q } = await supabaseAdmin
      .from("quotations")
      .select(
        "lead_id, quote_number, version, revision_note, customer_name, customer_email, items, subtotal, apons, mrp, discount_percent, gst_enabled, gst_amount, tax_percent, discount_amount, total_amount, advance_amount, area_sqft, rate_per_sqft, notes, purpose, special_requirements, status, customer_remark, sent_at, decided_at, paid_at, created_at, payment_schedule",
      )
      .eq("public_token", data.token)
      .maybeSingle();
    if (!q) throw new Error("This quotation link is not valid.");

    const [settings, leadResult] = await Promise.all([
      loadQuotationSettings(supabaseAdmin),
      supabaseAdmin
        .from("leads")
        .select("phone, address, city, state")
        .eq("id", q.lead_id)
        .maybeSingle(),
    ]);
    const lead = leadResult.data;
    const quotation: {
        quote_number: string;
        version: number;
        revision_note: string | null;
        customer_name: string;
        customer_email: string | null;
        customer_phone: string | null;
        customer_address: string | null;
        items: { name: string; amount: number; rate?: number; description?: string | null }[];
        subtotal: number;
        apons: number;
        mrp: number;
        discount_percent: number;
        gst_enabled: boolean;
        gst_amount: number;
        total_amount: number;
        advance_amount: number;
        area_sqft: number | null;
        rate_per_sqft: number;
        notes: string | null;
        purpose: string | null;
        special_requirements: string | null;
        status: string;
        customer_remark: string | null;
        sent_at: string | null;
        decided_at: string | null;
        paid_at: string | null;
        created_at: string;
        payment_schedule: { stage: string; amount: number }[];
        discount_amount: number | null;
        tax_percent: number | null;
      } = {
        ...q,
        items: quotationItemsOf(q.items),
        payment_schedule: paymentScheduleOf(q.payment_schedule),
        customer_phone: lead?.phone ?? null,
        customer_address: [lead?.address, lead?.city, lead?.state].filter(Boolean).join(", ") || null,
      };
    return {
      quotation,
      billing: settings.billing,
      deliverables: (await import("./service-deliverables")).deliverablesForItems(
        quotationItemRefs(q.items),
        settings.serviceNames,
        settings.serviceDeliverables,
      ),
      terms: (await import("./service-terms")).termsForQuotation(
        settings,
        quotationItemRefs(q.items),
        q.purpose,
      ),
      upiId: settings.upiId,
      qrUrl: settings.qrUrl,
    };
  });

/** Super admin removes a quotation that has not turned into a paid project. */
export const deleteQuotation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "super_admin",
    });
    if (!isAdmin) throw new Error("Only the super admin can delete quotations.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: q } = await supabaseAdmin
      .from("quotations")
      .select("id, status, project_id")
      .eq("id", data.id)
      .maybeSingle();
    if (!q) throw new Error("Quotation not found.");
    const { count } = await supabaseAdmin
      .from("payment_requests")
      .select("id", { count: "exact", head: true })
      .eq("quotation_id", data.id)
      .eq("status", "confirmed");
    if (q.status === "paid" || q.project_id || (count ?? 0) > 0) {
      throw new Error("This quotation has a confirmed payment or project, so it cannot be deleted.");
    }
    await supabaseAdmin.from("payment_events").delete().eq("quotation_id", data.id);
    await supabaseAdmin.from("payment_requests").delete().eq("quotation_id", data.id);
    await supabaseAdmin.from("quotation_status_history").delete().eq("quotation_id", data.id);
    await supabaseAdmin.from("quotations").update({ root_quotation_id: null }).eq("root_quotation_id", data.id);
    const { error } = await supabaseAdmin.from("quotations").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Super admin only: mark a completed (paid) quotation that was issued WITHOUT GST as cancelled. */
export const cancelNonGstQuotation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "super_admin",
    });
    if (!isAdmin) throw new Error("Only the super admin can cancel quotations.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: q } = await supabaseAdmin
      .from("quotations")
      .select("id, status, gst_enabled")
      .eq("id", data.id)
      .maybeSingle();
    if (!q) throw new Error("Quotation not found.");
    if (q.gst_enabled) throw new Error("Only quotations without GST can be cancelled.");
    if (q.status !== "paid") throw new Error("Only completed (paid) quotations can be cancelled.");
    const { error } = await supabaseAdmin.from("quotations").update({ status: "cancelled" }).eq("id", data.id);
    if (error) throw new Error(error.message);
    await supabaseAdmin.from("quotation_status_history").insert({
      quotation_id: data.id,
      status: "cancelled",
      actor_id: context.userId,
      actor_label: "Super admin",
      note: "Marked cancelled (non-GST quotation)",
    });
    return { ok: true };
  });
