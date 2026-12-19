/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MAX_DISCOUNT_PERCENT } from "@/lib/crm/types";
import { toNumber } from "@/lib/checked";

const leadSchema = z.object({ leadId: z.string().uuid() });

const requestSchema = z.object({
  leadId: z.string().uuid(),
  quotationId: z.string().uuid().nullable().optional(),
  percent: z.number().min(0).max(MAX_DISCOUNT_PERCENT),
  reason: z.string().max(500).nullable().optional(),
});

const decideSchema = z.object({
  id: z.string().uuid(),
  decision: z.enum(["approve", "reject"]),
  note: z.string().max(500).nullable().optional(),
});

/** How much discount the signed-in user may apply on this lead right now. */
export const getDiscountAllowance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => leadSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { discountAllowance } = await import("./discounts.server");
    const allowance = await discountAllowance(
      context.supabase,
      context.userId,
      data.leadId,
    );

    const { data: pending } = await context.supabase
      .from("discount_approvals")
      .select("id, requested_percent, status, created_at")
      .eq("lead_id", data.leadId)
      .eq("requested_by", context.userId)
      .eq("status", "pending")
      .eq("kind", "discount")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    return {
      ...allowance,
      pending: pending
        ? { id: pending.id, percent: toNumber(pending.requested_percent) }
        : null,
    };
  });

/** Asks the head to allow a bigger discount on this lead. */
export const requestDiscountApproval = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => requestSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { approverFor, discountAllowance } = await import("./discounts.server");

    const allowance = await discountAllowance(supabase, userId, data.leadId);
    if (data.percent <= allowance.ownCap) {
      throw new Error(`${allowance.ownCap}% tak aapko approval ki zarurat nahi hai.`);
    }
    if (data.percent > allowance.requestableUpTo + 0.0001) {
      throw new Error(
        `Aap max ${allowance.requestableUpTo}% tak hi approval maang sakte hain.`,
      );
    }

    const { data: lead } = await supabase
      .from("leads")
      .select("id, name")
      .eq("id", data.leadId)
      .maybeSingle();
    if (!lead) throw new Error("Lead not found or not visible to you.");

    const approverId = await approverFor(supabase, userId);

    const { data: row, error } = await supabase
      .from("discount_approvals")
      .insert({
        lead_id: data.leadId,
        quotation_id: data.quotationId ?? null,
        requested_by: userId,
        approver_id: approverId,
        requested_percent: data.percent,
        reason: data.reason?.trim() || null,
        status: "pending",
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);

    const { data: me } = await supabase
      .from("profiles")
      .select("full_name, email")
      .eq("id", userId)
      .maybeSingle();
    const who = me?.full_name || me?.email || "An executive";

    if (approverId) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await supabaseAdmin.from("notifications").insert({
        user_id: approverId,
        is_read: false,
        title: `Discount approval: ${data.percent}% — ${lead.name}`,
        body: `${who} needs your approval for a ${data.percent}% discount.`,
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
          title: `Discount approval needed: ${data.percent}% on ${lead.name}`,
          lines: [
            `${who} has requested a ${data.percent}% discount for ${lead.name}.`,
            data.reason?.trim() || "No reason added.",
            "Approve or reject it from the Quotations page.",
          ],
          idempotencyKey: `discount-req-${row.id}`,
        });
      }
    }

    return { id: row.id, approverId };
  });

/** Requests waiting on the signed-in head. */
export const listDiscountApprovals = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("discount_approvals")
      .select(
        "id, lead_id, requested_percent, reason, status, decision_note, created_at, requested_by, approver_id, kind",
      )
      .order("created_at", { ascending: false })
      .limit(50);
    const rows = (data ?? []) as {
      id: string;
      lead_id: string;
      requested_percent: number;
      reason: string | null;
      status: string;
      decision_note: string | null;
      created_at: string;
      requested_by: string;
      approver_id: string | null;
      kind: string;
    }[];
    if (rows.length === 0) return [];

    const { data: leads } = await context.supabase
      .from("leads")
      .select("id, name")
      .in("id", [...new Set(rows.map((r) => r.lead_id))]);
    const { data: people } = await context.supabase
      .from("profiles")
      .select("id, full_name, email")
      .in("id", [...new Set(rows.map((r) => r.requested_by))]);

    const leadName = new Map(
      ((leads ?? []) as { id: string; name: string }[]).map((l) => [l.id, l.name]),
    );
    const personName = new Map(
      (
        (people ?? []) as { id: string; full_name: string | null; email: string | null }[]
      ).map((p) => [p.id, p.full_name || p.email || "Unnamed"]),
    );

    return rows.map((r) => ({
      id: r.id,
      leadId: r.lead_id,
      leadName: leadName.get(r.lead_id) ?? "Lead",
      percent: toNumber(r.requested_percent),
      kind: r.kind,
      reason: r.reason,
      status: r.status,
      decisionNote: r.decision_note,
      createdAt: r.created_at,
      requestedBy: personName.get(r.requested_by) ?? "Team member",
      isMine: r.requested_by === context.userId,
      canDecide: r.approver_id === context.userId || r.requested_by !== context.userId,
    }));
  });

/** Head approves or rejects a discount request. */
export const decideDiscountApproval = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => decideSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const status = data.decision === "approve" ? "approved" : "rejected";

    const { data: row, error } = await supabase
      .from("discount_approvals")
      .update({
        status,
        decision_note: data.note?.trim() || null,
        decided_by: userId,
        decided_at: new Date().toISOString(),
      })
      .eq("id", data.id)
      .eq("status", "pending")
      .select("id, requested_by, requested_percent, lead_id, kind, quotation_id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Ye request aapke liye nahi hai ya pehle hi decide ho chuki hai.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: lead } = await supabaseAdmin
      .from("leads")
      .select("name")
      .eq("id", row.lead_id)
      .maybeSingle();
    const percent = toNumber(row.requested_percent);

    if (row.kind === "gst_waiver") {
      let emailed = false;
      if (row.quotation_id) {
        await supabaseAdmin.from("quotation_status_history").insert({
          quotation_id: row.quotation_id,
          status: status === "approved" ? "manager_approved" : "manager_rejected",
          actor_id: userId,
          note:
            status === "approved"
              ? "Manager approved sending without GST"
              : `Manager rejected GST removal${data.note?.trim() ? ` — ${data.note.trim()}` : ""}. Quotation stays on hold.`,
        });
      }
      if (status === "approved" && row.quotation_id) {
        const { getRequest } = await import("@tanstack/react-start/server");
        const origin = new URL(getRequest().url).origin;
        const { releaseHeldQuotation } = await import("./gst-hold.server");
        emailed = (await releaseHeldQuotation(row.quotation_id, userId, origin)).emailed;
      }
      const gstTitle =
        status === "approved"
          ? `GST removal approved — ${lead?.name ?? "lead"}`
          : `GST removal rejected — ${lead?.name ?? "lead"}`;
      await supabaseAdmin.from("notifications").insert({
        user_id: row.requested_by,
        is_read: false,
        title: gstTitle,
        body:
          status === "approved"
            ? "Quotation without GST has been sent to the customer automatically."
            : `${data.note?.trim() || "Manager did not approve."} Quotation is still on hold — revise it with GST.`,
        link: "/leads",
      });
      return { status, emailed };
    }

    // Held revision: approving sends it to the customer straight away.
    let held = false;
    let emailed = false;
    if (row.quotation_id) {
      const { data: q } = await supabaseAdmin
        .from("quotations")
        .select("status")
        .eq("id", row.quotation_id)
        .maybeSingle();
      held = q?.status === "draft";
    }
    if (held && row.quotation_id) {
      await supabaseAdmin.from("quotation_status_history").insert({
        quotation_id: row.quotation_id,
        status: status === "approved" ? "manager_approved" : "manager_rejected",
        actor_id: userId,
        note:
          status === "approved"
            ? `Head approved ${percent}% discount`
            : `Head rejected ${percent}% discount${data.note?.trim() ? ` — ${data.note.trim()}` : ""}. Quotation stays on hold.`,
      });
      if (status === "approved") {
        await supabaseAdmin
          .from("discount_approvals")
          .update({ used_at: new Date().toISOString() })
          .eq("id", row.id);
        const { getRequest } = await import("@tanstack/react-start/server");
        const origin = new URL(getRequest().url).origin;
        const { releaseHeldQuotation } = await import("./gst-hold.server");
        emailed = (await releaseHeldQuotation(row.quotation_id, userId, origin)).emailed;
      }
      await supabaseAdmin.from("notifications").insert({
        user_id: row.requested_by,
        is_read: false,
        title:
          status === "approved"
            ? `Discount approved: ${percent}% — ${lead?.name ?? "lead"}`
            : `Discount rejected: ${percent}% — ${lead?.name ?? "lead"}`,
        body:
          status === "approved"
            ? "Revised quotation has been sent to the customer automatically."
            : `${data.note?.trim() || "Head did not approve."} Quotation is on hold — revise it within your limit.`,
        link: "/leads",
      });
      return { status, emailed };
    }

    const title =
      status === "approved"
        ? `Discount approved: ${percent}% — ${lead?.name ?? "lead"}`
        : `Discount rejected: ${percent}% — ${lead?.name ?? "lead"}`;

    await supabaseAdmin.from("notifications").insert({
      user_id: row.requested_by,
        is_read: false,
      title,
      body:
        status === "approved"
          ? `You can now apply up to ${percent}% on this lead's next revision.`
          : data.note?.trim() || "Your head did not approve this discount.",
      link: "/leads",
    });

    const { data: requester } = await supabaseAdmin
      .from("profiles")
      .select("email")
      .eq("id", row.requested_by)
      .maybeSingle();
    if (requester?.email) {
      const { notifyStaff } = await import("./notify.server");
      await notifyStaff({
        to: requester.email,
        title,
        lines: [
          status === "approved"
            ? `Your ${percent}% discount for ${lead?.name ?? "the lead"} is approved. Apply it on the next revision.`
            : `Your ${percent}% discount request for ${lead?.name ?? "the lead"} was rejected.`,
          data.note?.trim() || "No note added.",
        ],
        idempotencyKey: `discount-decision-${row.id}`,
      });
    }

    return { status };
  });
