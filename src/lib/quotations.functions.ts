import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { itemSchema } from "@/lib/quotation-item-schema";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { computeQuotationTotals, DEFAULT_RATE_PER_SQFT, MAX_DISCOUNT_PERCENT } from "@/lib/crm/types";
import { toNumber } from "@/lib/checked";
import { paymentScheduleOf, quotationItemsOf, quotationLineAmounts } from "@/lib/json-shapes";

const createSchema = z.object({
  leadId: z.string().uuid(),
  items: z.array(itemSchema).min(1),
  advanceAmount: z.number().min(0),
  advancePercent: z.number().min(0).max(100).nullable().optional(),
  advanceLabel: z.string().max(160).nullable().optional(),
  balanceLabel: z.string().max(160).nullable().optional(),
  notes: z.string().nullable().optional(),
  purpose: z.string().max(120).nullable().optional(),
  specialRequirements: z.string().max(1000).nullable().optional(),
  areaSqft: z.number().min(0).nullable().optional(),
  ratePerSqft: z.number().min(0).optional(),
  apons: z.number().min(0).optional(),
  mrp: z.number().min(0).optional(),
  discountPercent: z.number().min(0).max(MAX_DISCOUNT_PERCENT).optional(),
  discountAmount: z.number().min(0).optional(),
  gstEnabled: z.boolean().optional(),
  gstReason: z.string().max(500).nullable().optional(),
  validUntil: z.string().max(20).nullable().optional(),
  /** "draft" keeps it internal; "send" freezes it and emails the customer. */
  mode: z.enum(["draft", "send"]).optional(),
  /** Set when this is a revision of an existing quotation. */
  reviseOf: z.string().uuid().nullable().optional(),
  revisionNote: z.string().max(500).nullable().optional(),
  paymentType: z.enum(["total", "parts"]).optional(),
  partsCount: z.number().min(1).max(12).optional(),
  paymentSchedule: z
    .array(z.object({ stage: z.string().min(1), amount: z.number().min(0) }))
    .optional(),
});

const tokenSchema = z.object({ token: z.string().min(10) });

const respondSchema = z.object({
  token: z.string().min(10),
  decision: z.enum(["approve", "deny"]),
  remark: z.string().nullable().optional(),
});

function originOf() {
  const request = getRequest();
  return new URL(request.url).origin;
}

/**
 * Creates (or revises) a quotation for a lead and emails it to the customer.
 * Sending a quotation moves the lead from Follow-up to Interested; a revision
 * keeps the lead in Interested and stores a new version record.
 */
export const createQuotation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => createSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: lead, error: leadError } = await supabase
      .from("leads")
      .select("id, name, email, status, assigned_to, area_sqft")
      .eq("id", data.leadId)
      .maybeSingle();
    if (leadError) throw new Error(leadError.message);
    if (!lead) throw new Error("Lead not found or not visible to you.");

    const { makeQuoteNumber, makeToken, sendQuotationEmail } = await import(
      "@/lib/quotations.server"
    );
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const isRevision = Boolean(data.reviseOf);
    // Discount only ever exists on a revision — V1 is always full price.
    const discountPercent = isRevision ? (data.discountPercent ?? 0) : 0;
    const discountAmount = isRevision ? (data.discountAmount ?? 0) : 0;
    const gstEnabled = data.gstEnabled ?? false;
    const apons = data.apons ?? 0;
    const totals = computeQuotationTotals({
      items: data.items,
      apons,
      discountPercent,
      discountAmount,
      gstEnabled,
    });
    // Discount ceiling by role: executive 5%, head 10%, more only with an
    // approved request from the head (flat rupees count towards the same cap).
    // Above the user's own limit: hold the revision and send it to the head;
    // it goes to the customer automatically once the head approves.
    let heldForDiscount = false;
    let discountPct = 0;
    if (totals.discount > 0 && totals.subtotal > 0) {
      discountPct = Math.round((totals.discount / totals.subtotal) * 10000) / 100;
      const { assertDiscountAllowed, discountAllowance } = await import("./discounts.server");
      const allowance = await discountAllowance(supabase, userId, lead.id);
      if (allowance.tier !== "super_admin" && discountPct > allowance.maxPercent + 0.0001) {
        if (discountPct > allowance.requestableUpTo + 0.0001) {
          throw new Error(`Aap max ${allowance.requestableUpTo}% tak hi discount de sakte hain.`);
        }
        heldForDiscount = true;
      } else {
        await assertDiscountAllowed(supabase, userId, lead.id, discountPct);
      }
    }

    if (data.advanceAmount > totals.total) {
      throw new Error("Advance cannot exceed the total.");
    }
    // GST off: hold the quotation until the manager approves.
    let heldForGst = false;
    if ((data.mode ?? "send") === "send" && !gstEnabled) {
      const { needsGstApproval } = await import("./gst-hold.server");
      heldForGst = await needsGstApproval(supabase, userId, null);
    }
    const sending = (data.mode ?? "send") === "send" && !heldForGst && !heldForDiscount;

    // Revision chain bookkeeping.
    let rootId: string | null = null;
    let version = 1;
    if (data.reviseOf) {
      const { data: previous } = await supabaseAdmin
        .from("quotations")
        .select("id, lead_id, root_quotation_id, version, status")
        .eq("id", data.reviseOf)
        .maybeSingle();
      if (!previous || previous.lead_id !== lead.id) {
        throw new Error("The quotation you are revising was not found.");
      }
      if (previous.status === "paid") {
        throw new Error("A paid quotation cannot be revised.");
      }
      rootId = (previous.root_quotation_id) ?? previous.id;
      const { data: siblings } = await supabaseAdmin
        .from("quotations")
        .select("version")
        .eq("root_quotation_id", rootId)
        .order("version", { ascending: false })
        .limit(1);
      version = toNumber(siblings?.[0]?.version ?? previous.version ?? 1) + 1;
    }

    // Team that owns the first selected service handles the project.
    const serviceIds = data.items
      .map((i) => i.service_id)
      .filter((id): id is string => Boolean(id));
    let departmentId: string | null = null;
    if (serviceIds.length > 0) {
      const { data: services } = await supabaseAdmin
        .from("services")
        .select("id, department_id")
        .in("id", serviceIds);
      departmentId =
        services?.find((s: { department_id: string | null }) => s.department_id)
          ?.department_id ?? null;
    }

    const token = makeToken();
    const quoteNumber = makeQuoteNumber(lead.name);
    const now = new Date().toISOString();

    const { data: quotation, error } = await supabaseAdmin
      .from("quotations")
      .insert({
        lead_id: lead.id,
        created_by: userId,
        quote_number: quoteNumber,
        customer_name: lead.name,
        customer_email: lead.email,
        items: data.items,
        total_amount: totals.total,
        subtotal: totals.subtotal,
        advance_amount: data.advanceAmount,
        advance_percent: data.advancePercent ?? null,
        advance_label: data.advanceLabel ?? "Advance to start work",
        balance_label: data.balanceLabel ?? "Balance on completion",
        notes: data.notes ?? null,
        purpose: data.purpose ?? null,
        special_requirements: data.specialRequirements ?? null,
        status: sending ? "sent" : "draft",
        assigned_department_id: departmentId,
        public_token: token,
        version,
        revision_note: data.revisionNote ?? null,
        area_sqft: data.areaSqft ?? lead.area_sqft ?? null,
        rate_per_sqft: data.ratePerSqft ?? DEFAULT_RATE_PER_SQFT,
        apons,
        mrp: data.mrp ?? 0,
        discount_percent: discountPercent,
        discount_amount: discountAmount,
        gst_enabled: gstEnabled,
        gst_amount: Math.round(totals.gst),
        sent_at: now,
        tax_percent: gstEnabled ? 18 : 0,
        valid_until:
          data.validUntil ||
          new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString().slice(0, 10),
        payment_type: data.paymentType ?? "parts",
        parts_count: data.partsCount ?? 1,
        payment_schedule: data.paymentSchedule ?? [],
      })
      .select("id, quote_number, public_token")
      .single();
    if (error) throw new Error(error.message);

    await supabaseAdmin
      .from("quotations")
      .update({ root_quotation_id: rootId ?? quotation.id })
      .eq("id", quotation.id);

    if (data.reviseOf) {
      await supabaseAdmin
        .from("quotations")
        .update({ superseded_at: new Date().toISOString() })
        .eq("root_quotation_id", rootId ?? quotation.id)
        .neq("id", quotation.id)
        .is("superseded_at", null);
    }

    await supabaseAdmin.from("quotation_status_history").insert({
      quotation_id: quotation.id,
      status: sending ? "sent" : "draft",
      actor_id: userId,
      note: data.revisionNote ?? null,
    });

    // Sending a quotation always parks the lead in Interested. A qualified
    // lead stays qualified — that stage is payment driven.
    if (sending && lead.status !== "qualified") {
      await supabaseAdmin
        .from("leads")
        .update({ status: "interested" })
        .eq("id", lead.id);
    }

    await supabaseAdmin.from("audit_logs").insert({
      actor_id: userId,
      entity_type: "lead",
      entity_id: lead.id,
      entity_label: lead.name,
      action: !sending
        ? "quotation_drafted"
        : data.reviseOf
          ? "quotation_revised"
          : "quotation_sent",
      field_name: "quotation",
      old_value: data.reviseOf ? `v${version - 1}` : lead.status,
      new_value: `${quoteNumber} · v${version}${data.revisionNote ? ` · ${data.revisionNote}` : ""}`,
    });

    if (heldForGst) {
      const { raiseGstHold } = await import("./gst-hold.server");
      await raiseGstHold({
        supabase,
        userId,
        quotationId: quotation.id,
        leadId: lead.id,
        leadName: lead.name,
        quoteNumber: `${quoteNumber} (v${version})`,
        reason: data.gstReason ?? null,
      });
    }

    if (heldForDiscount) {
      const { raiseDiscountHold } = await import("./gst-hold.server");
      await raiseDiscountHold({
        supabase,
        userId,
        quotationId: quotation.id,
        leadId: lead.id,
        leadName: lead.name,
        quoteNumber: `${quoteNumber} (v${version})`,
        percent: discountPct,
        reason: data.revisionNote ?? null,
      });
    }

    const link = `${originOf()}/q/${token}`;
    let emailed = false;
    if (sending && lead.email) {
      try {
        emailed = await sendQuotationEmail({
          to: lead.email,
          name: lead.name,
          quoteNumber: version > 1 ? `${quoteNumber} (V${version})` : quoteNumber,
          total: totals.total,
          advance: data.advanceAmount,
          items: data.items,
          link,
          schedule: data.paymentSchedule,
        });
      } catch {
        emailed = false;
      }
    }

    return {
      id: quotation.id,
      quoteNumber,
      version,
      link,
      emailed,
      heldForGst: heldForGst || heldForDiscount,
      heldForDiscount,
      status: sending ? ("sent" as const) : ("draft" as const),
    };
  });

/**
 * Freezes a draft version and emails it to the customer. Used by the
 * "Send to client" button when the quotation was saved as a draft first.
 */
export const sendQuotationVersion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ quotationId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { sendQuotationEmail } = await import("@/lib/quotations.server");

    const { data: quotation } = await supabaseAdmin
      .from("quotations")
      .select(
        "id, lead_id, quote_number, version, customer_name, customer_email, items, total_amount, advance_amount, public_token, status, gst_enabled, payment_schedule",
      )
      .eq("id", data.quotationId)
      .maybeSingle();
    if (!quotation) throw new Error("Quotation not found.");
    if (quotation.status !== "draft") {
      throw new Error("This version has already been sent to the customer.");
    }

    // Confirms the caller can see the lead this quotation belongs to.
    const { data: lead } = await supabase
      .from("leads")
      .select("id, status")
      .eq("id", quotation.lead_id)
      .maybeSingle();
    if (!lead) throw new Error("Lead not visible to you.");

    if (!quotation.gst_enabled) {
      const { needsGstApproval, raiseGstHold } = await import("./gst-hold.server");
      if (await needsGstApproval(supabase, userId, quotation.id)) {
        const { data: leadRow } = await supabaseAdmin
          .from("leads")
          .select("name")
          .eq("id", quotation.lead_id)
          .maybeSingle();
        await raiseGstHold({
          supabase,
          userId,
          quotationId: quotation.id,
          leadId: quotation.lead_id,
          leadName: leadRow?.name ?? quotation.customer_name,
          quoteNumber: quotation.version > 1 ? `${quotation.quote_number} (V${quotation.version})` : quotation.quote_number,
          reason: null,
        });
        return {
          link: `${originOf()}/q/${quotation.public_token}`,
          emailed: false,
          heldForGst: true,
          quoteNumber: quotation.quote_number,
        };
      }
    }

    const now = new Date().toISOString();
    await supabaseAdmin
      .from("quotations")
      .update({ status: "sent", sent_at: now })
      .eq("id", quotation.id);
    await supabaseAdmin.from("quotation_status_history").insert({
      quotation_id: quotation.id,
      status: "sent",
      actor_id: userId,
    });
    if (lead.status !== "qualified") {
      await supabaseAdmin.from("leads").update({ status: "interested" }).eq("id", lead.id);
    }

    const link = `${originOf()}/q/${quotation.public_token}`;
    let emailed = false;
    if (quotation.customer_email) {
      try {
        emailed = await sendQuotationEmail({
          to: quotation.customer_email,
          name: quotation.customer_name,
          quoteNumber: quotation.version > 1 ? `${quotation.quote_number} (V${quotation.version})` : quotation.quote_number,
          total: toNumber(quotation.total_amount),
          advance: toNumber(quotation.advance_amount),
          items: quotationLineAmounts(quotation.items),
          link,
          schedule: quotation.payment_schedule,
        });
      } catch {
        emailed = false;
      }
    }
    return { link, emailed, heldForGst: false, quoteNumber: quotation.quote_number };
  });

/** Full status trail of one quotation version. */
export const listQuotationStatusHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ quotationId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("quotation_status_history")
      .select("id, status, note, created_at, actor_id")
      .eq("quotation_id", data.quotationId)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return (rows ?? []).map((r) => ({
      id: r.id,
      status: r.status,
      note: (r.note) ?? null,
      created_at: r.created_at,
      actor_id: (r.actor_id) ?? null,
    }));
  });


/** One quotation version row returned to the lead timeline. */
export interface LeadQuotationRow {
  id: string;
  quote_number: string;
  version: number;
  revision_note: string | null;
  items: { service_id: string | null; name: string; amount: number; rate?: number }[];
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
  status: string;
  customer_remark: string | null;
  public_token: string;
  created_by: string | null;
  sent_at: string | null;
  decided_at: string | null;
  paid_at: string | null;
  superseded_at: string | null;
  created_at: string;
  purpose: string | null;
  special_requirements: string | null;
}

/** Every quotation version raised for one lead, newest first. */
export const listLeadQuotations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ leadId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: lead } = await context.supabase
      .from("leads")
      .select("id")
      .eq("id", data.leadId)
      .maybeSingle();
    if (!lead) return [];

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows } = await supabaseAdmin
      .from("quotations")
      .select(
        "id, quote_number, version, revision_note, items, subtotal, apons, mrp, discount_percent, gst_enabled, gst_amount, total_amount, advance_amount, area_sqft, rate_per_sqft, status, customer_remark, public_token, created_by, sent_at, decided_at, paid_at, superseded_at, created_at, purpose, special_requirements, payment_type, parts_count, payment_schedule",
      )
      .eq("lead_id", data.leadId)
      .is("project_id", null)
      .order("created_at", { ascending: false });
    return (rows ?? []).map((row) => ({
      ...row,
      items: quotationItemsOf(row.items),
      payment_schedule: paymentScheduleOf(row.payment_schedule),
    }));
  });


/** Public: read one quotation by its secret link token. */
export const getPublicQuotation = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => tokenSchema.parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: q } = await supabaseAdmin
      .from("quotations")
      .select(
        "lead_id, quote_number, version, customer_name, customer_email, items, total_amount, advance_amount, notes, purpose, special_requirements, status, customer_remark, sent_at, paid_at, created_at, payment_schedule, gst_enabled, subtotal, discount_amount, gst_amount, tax_percent",
      )
      .eq("public_token", data.token)
      .maybeSingle();
    if (!q || ["draft", "pending_head"].includes(q.status)) throw new Error("This quotation link is not valid.");
    const { data: lead } = await supabaseAdmin
      .from("leads")
      .select("phone, address, city, state")
      .eq("id", q.lead_id)
      .maybeSingle();
    return {
      ...q,
      customer_phone: lead?.phone ?? null,
      customer_address: [lead?.address, lead?.city, lead?.state].filter(Boolean).join(", ") || null,
    };
  });

/** Public: customer approves or denies the quotation. */
export const respondToQuotation = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => respondSchema.parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: q } = await supabaseAdmin
      .from("quotations")
      .select("id, lead_id, project_id, quote_number, customer_name, status")
      .eq("public_token", data.token)
      .maybeSingle();
    if (!q) throw new Error("This quotation link is not valid.");
    if (q.status !== "sent") throw new Error("This quotation was already answered.");

    if (data.decision === "deny" && !data.remark?.trim()) {
      throw new Error("Please tell us why so the team can revise the quotation.");
    }

    const approved = data.decision === "approve";

    await supabaseAdmin
      .from("quotations")
      .update({
        status: approved ? "approved" : "denied",
        customer_remark: data.remark?.trim() || null,
        decided_at: new Date().toISOString(),
      })
      .eq("id", q.id);

    if (q.project_id) {
      const { recordProjectUpdate } = await import("./project-updates.server");
      await recordProjectUpdate(supabaseAdmin, {
        projectId: q.project_id,
        eventType: approved ? "extra_quotation_approved" : "extra_quotation_denied",
        title: approved
          ? "Execution quotation approved"
          : "Execution quotation declined",
        body: approved
          ? `You approved quotation ${q.quote_number}. Please pay the advance so we can start this work.`
          : `Quotation ${q.quote_number} was declined${data.remark?.trim() ? `: ${data.remark.trim()}` : ""}. Our team will revise it.`,
      });
      return { status: approved ? "approved" : "denied" };
    }

    // The lead stays in Interested either way — Qualified only happens once the
    // advance payment is approved by finance.
    await supabaseAdmin
      .from("leads")
      .update({
        status: "interested",
        ...(approved ? {} : { next_follow_up: new Date().toISOString().slice(0, 10) }),
      })
      .eq("id", q.lead_id);


    // The welcome kit + portal login go out only once finance confirms the
    // advance payment (see finalizePaidQuotation), not on approval alone.



    await supabaseAdmin.from("audit_logs").insert({
      actor_id: null,
      entity_type: "lead",
      entity_id: q.lead_id,
      entity_label: q.customer_name,
      action: approved ? "quotation_approved" : "quotation_denied",
      field_name: "quotation",
      old_value: q.quote_number,
      new_value: data.remark?.trim() || (approved ? "Approved by customer" : "Denied"),
    });

    return { status: approved ? "approved" : "denied" };
  });


