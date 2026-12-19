import { toNumber } from "@/lib/checked";
import { quotationLineAmounts } from "@/lib/json-shapes";
/**
 * GST-off quotations are held until the sales user's manager approves.
 * The approval row lives in discount_approvals with kind = 'gst_waiver'.
 * Once approved, the held quotation is sent to the customer automatically.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
type Sb = any;

/** True when this quotation still needs the manager's GST approval. */
export async function needsGstApproval(
  supabase: Sb,
  userId: string,
  quotationId: string | null,
) {
  const { isSuperAdmin } = await import("./handover.server");
  if (await isSuperAdmin(supabase, userId)) return false;
  if (!quotationId) return true;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("discount_approvals")
    .select("id")
    .eq("quotation_id", quotationId)
    .eq("kind", "gst_waiver")
    .eq("status", "approved")
    .limit(1)
    .maybeSingle();
  return !data;
}

/** Creates (once) the pending GST request for a held quotation and alerts the manager. */
export async function raiseGstHold(input: {
  supabase: Sb;
  userId: string;
  quotationId: string;
  leadId: string;
  leadName: string;
  quoteNumber: string;
  reason: string | null;
}) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: existing } = await supabaseAdmin
    .from("discount_approvals")
    .select("id")
    .eq("quotation_id", input.quotationId)
    .eq("kind", "gst_waiver")
    .eq("status", "pending")
    .limit(1)
    .maybeSingle();
  if (existing) return;

  const { approverFor } = await import("./discounts.server");
  const approverId = await approverFor(input.supabase, input.userId);
  const reason = input.reason?.trim() || null;

  const { data: row } = await supabaseAdmin
    .from("discount_approvals")
    .insert({
      kind: "gst_waiver",
      lead_id: input.leadId,
      quotation_id: input.quotationId,
      requested_by: input.userId,
      approver_id: approverId,
      requested_percent: 0,
      reason,
      status: "pending",
    })
    .select("id")
    .single();

  await supabaseAdmin.from("quotation_status_history").insert({
    quotation_id: input.quotationId,
    status: "pending_manager",
    actor_id: input.userId,
    note: "GST off — waiting for manager approval before it goes to the customer",
  });

  const { data: me } = await supabaseAdmin
    .from("profiles")
    .select("full_name, email")
    .eq("id", input.userId)
    .maybeSingle();
  const who = me?.full_name || me?.email || "A sales user";
  const title = `GST removal approval — ${input.leadName}`;
  const body = `${who} wants to send quotation ${input.quoteNumber} without GST. It will go to the customer only after you approve.`;

  if (approverId) {
    await supabaseAdmin.from("notifications").insert({
      user_id: approverId,
      is_read: false,
      title,
      body,
      link: "/quotations",
    });
    const { data: head } = await supabaseAdmin
      .from("profiles")
      .select("email")
      .eq("id", approverId)
      .maybeSingle();
    if (head?.email) {
      const { notifyStaff } = await import("./notify.server");
      await notifyStaff({
        to: head.email,
        title,
        lines: [body, "Approve or reject it from the Quotations page."],
        idempotencyKey: `gst-hold-${row?.id ?? input.quotationId}`,
      });
    }
  }
  await supabaseAdmin.rpc("notify_super_admins", {
    _title: title,
    _body: body,
    _link: "/quotations",
  });
}

/** Sends a held (draft) quotation to the customer after approval. */
export async function releaseHeldQuotation(quotationId: string, actorId: string, origin: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { sendQuotationEmail } = await import("./quotations.server");
  const { data: q } = await supabaseAdmin
    .from("quotations")
    .select(
      "id, lead_id, quote_number, version, customer_name, customer_email, items, total_amount, advance_amount, public_token, status, payment_schedule",
    )
    .eq("id", quotationId)
    .maybeSingle();
  if (!q || q.status !== "draft") return { emailed: false };
  // Another approval (GST or discount) still pending on this quotation — keep holding.
  const { data: stillPending } = await supabaseAdmin
    .from("discount_approvals")
    .select("id")
    .eq("quotation_id", quotationId)
    .eq("status", "pending")
    .limit(1)
    .maybeSingle();
  if (stillPending) return { emailed: false };

  const now = new Date().toISOString();
  await supabaseAdmin.from("quotations").update({ status: "sent", sent_at: now }).eq("id", q.id);
  await supabaseAdmin.from("quotation_status_history").insert({
    quotation_id: q.id,
    status: "sent",
    actor_id: actorId,
    note: "Sent automatically after manager approval",
  });
  const { data: lead } = await supabaseAdmin
    .from("leads")
    .select("status")
    .eq("id", q.lead_id)
    .maybeSingle();
  if (lead && lead.status !== "qualified") {
    await supabaseAdmin.from("leads").update({ status: "interested" }).eq("id", q.lead_id);
  }

  let emailed = false;
  if (q.customer_email) {
    try {
      emailed = await sendQuotationEmail({
        to: q.customer_email,
        name: q.customer_name,
        quoteNumber: `${q.quote_number} (v${q.version})`,
        total: toNumber(q.total_amount),
        advance: toNumber(q.advance_amount),
        items: quotationLineAmounts(q.items),
        link: `${origin}/q/${q.public_token}`,
        schedule: q.payment_schedule,
      });
    } catch {
      emailed = false;
    }
  }
  return { emailed };
}

/** Holds a revision whose discount is above the user's limit and asks the head. */
export async function raiseDiscountHold(input: {
  supabase: Sb;
  userId: string;
  quotationId: string;
  leadId: string;
  leadName: string;
  quoteNumber: string;
  percent: number;
  reason: string | null;
}) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { approverFor } = await import("./discounts.server");
  const approverId = await approverFor(input.supabase, input.userId);

  const { data: row } = await supabaseAdmin
    .from("discount_approvals")
    .insert({
      kind: "discount",
      lead_id: input.leadId,
      quotation_id: input.quotationId,
      requested_by: input.userId,
      approver_id: approverId,
      requested_percent: input.percent,
      reason: input.reason?.trim() || null,
      status: "pending",
    })
    .select("id")
    .single();

  await supabaseAdmin.from("quotation_status_history").insert({
    quotation_id: input.quotationId,
    status: "pending_manager",
    actor_id: input.userId,
    note: `${input.percent}% discount — waiting for head approval before it goes to the customer`,
  });

  const { data: me } = await supabaseAdmin
    .from("profiles")
    .select("full_name, email")
    .eq("id", input.userId)
    .maybeSingle();
  const who = me?.full_name || me?.email || "A sales user";
  const title = `Discount approval: ${input.percent}% — ${input.leadName}`;
  const body = `${who} revised quotation ${input.quoteNumber} with ${input.percent}% discount. It will go to the customer automatically after you approve.`;

  if (approverId) {
    await supabaseAdmin.from("notifications").insert({
      user_id: approverId,
      is_read: false,
      title,
      body,
      link: "/quotations",
    });
    const { data: head } = await supabaseAdmin
      .from("profiles")
      .select("email")
      .eq("id", approverId)
      .maybeSingle();
    if (head?.email) {
      const { notifyStaff } = await import("./notify.server");
      await notifyStaff({
        to: head.email,
        title,
        lines: [body, "Approve or reject it from the Quotations page."],
        idempotencyKey: `discount-hold-${row?.id ?? input.quotationId}`,
      });
    }
  }
  await supabaseAdmin.rpc("notify_super_admins", { _title: title, _body: body, _link: "/quotations" });
}
