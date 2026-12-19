import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isRecord, toNumber, toText } from "@/lib/checked";
import { type DbClient } from "@/lib/db-client";
import { paymentQrSettings } from "@/lib/json-shapes";
const QR_KEY = "payment_qr";
const BUCKET = "payment-proofs";

const tokenSchema = z.object({ token: z.string().min(10) });

const submitSchema = z.object({
  token: z.string().min(10),
  method: z.enum(["online", "cash"]),
  note: z.string().max(500).nullable().optional(),
  proof: z
    .object({
      base64: z.string().min(20).max(8_000_000),
      contentType: z.string().min(3).max(80),
      fileName: z.string().max(160).optional(),
    })
    .nullable()
    .optional(),
});

const settingsSchema = z.object({
  upiId: z.string().max(120).nullable().optional(),
  instructions: z.string().max(500).nullable().optional(),
  qr: z
    .object({
      base64: z.string().min(20).max(8_000_000),
      contentType: z.string().min(3).max(80),
    })
    .nullable()
    .optional(),
});

const assignSchema = z.object({
  requestId: z.string().uuid(),
  assignedTo: z.string().uuid().nullable(),
});

const decideSchema = z.object({
  requestId: z.string().uuid(),
  decision: z.enum(["confirm", "reject"]),
  notes: z.string().max(500).nullable().optional(),
});

function originOf() {
  return new URL(getRequest().url).origin;
}

function decodeBase64(input: string): Uint8Array {
  const clean = input.includes(",") ? input.slice(input.indexOf(",") + 1) : input;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function signed(admin: DbClient, path: string | null | undefined) {
  if (!path) return null;
  const { data } = await admin.storage.from(BUCKET).createSignedUrl(path, 60 * 60);
  return data?.signedUrl ?? null;
}

/** Public: QR image + UPI id the super admin configured. */
export const getPaymentSettings = createServerFn({ method: "POST" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("app_settings")
    .select("value")
    .eq("key", QR_KEY)
    .maybeSingle();
  const value = paymentQrSettings(data?.value);
  return {
    upiId: value.upi_id,
    instructions: value.instructions,
    qrUrl: await signed(supabaseAdmin, value.qr_path),
  };
});

/** Super admin uploads the QR the customer scans. */
export const savePaymentSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => settingsSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "super_admin",
    });
    if (!isAdmin) throw new Error("Only the super admin can change payment settings.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: existing } = await supabaseAdmin
      .from("app_settings")
      .select("value")
      .eq("key", QR_KEY)
      .maybeSingle();
    const current = paymentQrSettings(existing?.value);

    let qrPath = current.qr_path;
    if (data.qr) {
      const ext = data.qr.contentType.includes("png") ? "png" : "jpg";
      qrPath = `qr/payment-qr-${Date.now()}.${ext}`;
      const { error } = await supabaseAdmin.storage
        .from(BUCKET)
        .upload(qrPath, decodeBase64(data.qr.base64), {
          contentType: data.qr.contentType,
          upsert: true,
        });
      if (error) throw new Error(error.message);
    }

    const value = {
      upi_id: data.upiId ?? current.upi_id,
      instructions: data.instructions ?? current.instructions,
      qr_path: qrPath,
    };

    const { error } = await supabaseAdmin
      .from("app_settings")
      .upsert({ key: QR_KEY, value, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);

    return { ok: true, qrUrl: await signed(supabaseAdmin, qrPath) };
  });

/** Public: customer chooses online (with screenshot) or cash. */
export const submitPaymentRequest = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => submitSchema.parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: q } = await supabaseAdmin
      .from("quotations")
      .select(
        "id, lead_id, quote_number, customer_name, customer_email, advance_amount, status",
      )
      .eq("public_token", data.token)
      .maybeSingle();
    if (!q) throw new Error("This quotation link is not valid.");
    if (q.status === "paid") throw new Error("This quotation is already paid.");
    if (q.status !== "approved") throw new Error("Approve the quotation first.");
    if (data.method === "online" && !data.proof) {
      throw new Error("Please attach the payment screenshot.");
    }

    const { data: open } = await supabaseAdmin
      .from("payment_requests")
      .select("id, status")
      .eq("quotation_id", q.id)
      .in("status", ["pending", "assigned"])
      .maybeSingle();
    if (open) throw new Error("Our finance team is already reviewing your payment.");

    let proofPath: string | null = null;
    if (data.proof) {
      const ext = data.proof.contentType.includes("png") ? "png" : "jpg";
      proofPath = `proofs/${q.id}-${Date.now()}.${ext}`;
      const { error } = await supabaseAdmin.storage
        .from(BUCKET)
        .upload(proofPath, decodeBase64(data.proof.base64), {
          contentType: data.proof.contentType,
          upsert: true,
        });
      if (error) throw new Error(error.message);
    }

    const { data: created, error } = await supabaseAdmin
      .from("payment_requests")
      .insert({
        quotation_id: q.id,
        lead_id: q.lead_id,
        customer_name: q.customer_name,
        customer_email: q.customer_email,
        amount: toNumber(q.advance_amount ?? 0),
        method: data.method,
        purpose: "advance",
        status: "pending",
        proof_path: proofPath,
        customer_note: data.note?.trim() || null,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);

    const { logPaymentEvent, routeToFinanceHead } = await import("./payment-events.server");
    await logPaymentEvent(supabaseAdmin, {
      paymentRequestId: created.id,
      quotationId: q.id,
      action: data.method === "online" ? "proof_submitted" : "cash_declared",
      amount: toNumber(q.advance_amount ?? 0),
      note: data.note?.trim() || `First payment against quotation ${q.quote_number}.`,
      actorName: q.customer_name,
      actorEmail: q.customer_email,
      actorSide: "customer",
    });
    await routeToFinanceHead(supabaseAdmin, {
      paymentRequestId: created.id,
      quotationId: q.id,
      amount: toNumber(q.advance_amount ?? 0),
      customerName: q.customer_name,
      reason: `First payment for quotation ${q.quote_number} needs verification.`,
    });

    await supabaseAdmin.from("audit_logs").insert({
      actor_id: null,
      entity_type: "lead",
      entity_id: q.lead_id,
      entity_label: q.customer_name,
      action: data.method === "online" ? "payment_proof_submitted" : "cash_payment_requested",
      field_name: "payment",
      old_value: q.quote_number,
      new_value: data.method,
    });

    return { ok: true, method: data.method };
  });

/** Public: state of the customer's own payment request. */
export const getMyPaymentRequest = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => tokenSchema.parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: q } = await supabaseAdmin
      .from("quotations")
      .select("id")
      .eq("public_token", data.token)
      .maybeSingle();
    if (!q) return null;
    const { data: row } = await supabaseAdmin
      .from("payment_requests")
      .select("method, status, notes, created_at, confirmed_at")
      .eq("quotation_id", q.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    return row ?? null;
  });

/** Finance desk list. RLS scopes it: head sees all, member sees own. */
export const listPaymentRequests = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: rows, error } = await context.supabase
      .from("payment_requests")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(300);
    if (error) throw new Error(error.message);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return Promise.all(
      (rows ?? []).map(async (r) => ({
        ...r,
        proof_url: await signed(supabaseAdmin, r.proof_path),
      })),
    );
  });

/**
 * Finance head / super admin assigns a request down to their team. A member who
 * currently holds the request can forward it further down their own reporting
 * line (never sideways or upwards).
 */
export const assignPaymentRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => assignSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: canLead } = await context.supabase.rpc("is_finance_lead", {
      _user: context.userId,
    });

    if (!canLead) {
      const { data: current } = await context.supabase
        .from("payment_requests")
        .select("assigned_to")
        .eq("id", data.requestId)
        .maybeSingle();

      if (!current || current.assigned_to !== context.userId) {
        throw new Error("You can only forward requests that are assigned to you.");
      }

      if (data.assignedTo && data.assignedTo !== context.userId) {
        const { data: isBelow } = await context.supabase.rpc("is_downline", {
          _viewer: context.userId,
          _target: data.assignedTo,
        });
        if (!isBelow) {
          throw new Error("You can only forward this to someone in your own team.");
        }
        const { data: isFinance } = await context.supabase.rpc("is_finance_member", {
          _user: data.assignedTo,
        });
        if (!isFinance) {
          throw new Error("Payment requests can only be handled by the finance team.");
        }
      }
    }


    const { error } = await context.supabase
      .from("payment_requests")
      .update({
        assigned_to: data.assignedTo,
        status: data.assignedTo ? "assigned" : "pending",
      })
      .eq("id", data.requestId);
    if (error) throw new Error(error.message);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { actorIdentity, logPaymentEvent } = await import("./payment-events.server");
    const head = await actorIdentity(supabaseAdmin, context.userId);
    const member = await actorIdentity(supabaseAdmin, data.assignedTo);
    const { data: row } = await supabaseAdmin
      .from("payment_requests")
      .select("project_id, quotation_id, amount")
      .eq("id", data.requestId)
      .maybeSingle();

    await logPaymentEvent(supabaseAdmin, {
      paymentRequestId: data.requestId,
      projectId: row?.project_id ?? null,
      quotationId: row?.quotation_id ?? null,
      action: "assigned",
      amount: row?.amount != null ? toNumber(row.amount) : null,
      note: data.assignedTo
        ? `Finance head handed this to ${member.email ?? member.name ?? "a finance member"} for verification.`
        : "Pulled back to the finance head's desk.",
      actorId: context.userId,
      actorName: head.name,
      actorEmail: head.email,
      actorSide: "finance",
    });
    return { ok: true };
  });

/** Finance team confirms the money arrived (or rejects the proof). */
export const decidePaymentRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => decideSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: request, error } = await context.supabase
      .from("payment_requests")
      .select("*")
      .eq("id", data.requestId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!request) throw new Error("Request not found or not assigned to you.");
    if (request.status === "confirmed") throw new Error("Already confirmed.");

    const confirmed = data.decision === "confirm";
    const { data: financeAllowed } = await context.supabase.rpc("is_finance_member", { _user: context.userId });
    const { data: adminAllowed } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "super_admin" });
    if (!financeAllowed && !adminAllowed) throw new Error("Only Finance may decide payments.");
    const { data: quoteKind } = await context.supabase.from("quotations").select("purpose").eq("id", request.quotation_id).maybeSingle();
    const atomic = confirmed && (request.purpose === "balance" || quoteKind?.purpose === "Execution");
    let atomicResult: { projectId?: string; alreadyPaid?: boolean } | null = null;
    if (atomic) {
      const { data: result, error: confirmationError } = await context.supabase.rpc("confirm_project_payment", { _request: request.id, _notes: data.notes?.trim() || "" });
      if (confirmationError) throw new Error(confirmationError.message);
      if (isRecord(result)) {
        atomicResult = {
          ...(typeof result["projectId"] === "string" ? { projectId: result["projectId"] } : {}),
          ...(typeof result["alreadyPaid"] === "boolean" ? { alreadyPaid: result["alreadyPaid"] } : {}),
        };
      }
      if (atomicResult?.alreadyPaid) return { status: "confirmed" as const };
      if (atomicResult?.projectId) request.project_id = atomicResult.projectId;
    }

    const { error: updateError } = atomic ? { error: null } : await context.supabase
      .from("payment_requests")
      .update({
        status: confirmed ? "confirmed" : "rejected",
        notes: data.notes?.trim() || null,
        confirmed_by: context.userId,
        confirmed_at: new Date().toISOString(),
      })
      .eq("id", data.requestId);
    if (updateError) throw new Error(updateError.message);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { actorIdentity, logPaymentEvent } = await import("./payment-events.server");
    const { data: deciderRole } = await context.supabase.rpc("is_finance_lead", {
      _user: context.userId,
    });
    const decider = await actorIdentity(supabaseAdmin, context.userId);
    const deciderLabel = `${decider.email ?? decider.name ?? "a finance member"} (${
      deciderRole ? "finance head" : "finance team member"
    })`;

    await logPaymentEvent(supabaseAdmin, {
      paymentRequestId: request.id,
      projectId: request.project_id ?? null,
      quotationId: request.quotation_id ?? null,
      action: confirmed ? "confirmed" : "rejected",
      amount: toNumber(request.amount ?? 0),
      note: `${confirmed ? "Approved" : "Rejected"} by ${deciderLabel}${
        data.notes?.trim() ? ` — ${data.notes.trim()}` : ""
      }`,
      actorId: context.userId,
      actorName: decider.name,
      actorEmail: decider.email,
      actorSide: "finance",
    });

    if (!confirmed) return { status: "rejected" as const };

    // Balance collections raised by the sales team only settle the stage they
    // cover — the project and customer login already exist.
    if (request.purpose === "balance") {
      if (request.project_payment_id && !atomic) {
        await supabaseAdmin
          .from("project_payments")
          .update({
            status: "paid",
            paid_at: new Date().toISOString(),
            recorded_by: context.userId,
            reference: `${toText(request.method).toUpperCase()}-${toText(request.id).slice(0, 8).toUpperCase()}`,
          })
          .eq("id", request.project_payment_id);
      }
      if (request.project_id) {
        const { recordProjectUpdate } = await import("./project-updates.server");
        await recordProjectUpdate(supabaseAdmin, {
          projectId: request.project_id,
          eventType: "payment_received",
          title: "Payment received",
          body: `Our finance team confirmed a payment of ₹${Math.round(toNumber(request.amount ?? 0)).toLocaleString("en-IN")}${data.notes ? ` (${data.notes.trim()})` : ""}. Thank you!`,
          amount: toNumber(request.amount ?? 0),
          actorId: context.userId,
        });
      }
      return { status: "confirmed" as const };
    }

    const { finalizePaidQuotation } = await import("./finance.server");
    const result = atomicResult ?? await finalizePaidQuotation(supabaseAdmin, {
      quotationId: request.quotation_id,
      reference: `${toText(request.method).toUpperCase()}-${toText(request.id).slice(0, 8).toUpperCase()}`,
      origin: originOf(),
      notes: data.notes?.trim() || null,
    });

    // The first payment happens before the project exists, so its whole audit
    // trail is stitched onto the new project the moment it is created.
    if (result && "projectId" in result && result.projectId) {
      await supabaseAdmin
        .from("payment_events")
        .update({ project_id: result.projectId })
        .eq("payment_request_id", request.id);
      await supabaseAdmin
        .from("payment_requests")
        .update({ project_id: result.projectId })
        .eq("id", request.id);
      const { recordProjectUpdate } = await import("./project-updates.server");
      await recordProjectUpdate(supabaseAdmin, {
        projectId: result.projectId,
        eventType: "first_payment_confirmed",
        title: "First payment confirmed",
        body: `The first payment of ₹${Math.round(toNumber(request.amount ?? 0)).toLocaleString("en-IN")} was verified and approved by ${deciderLabel}.`,
        amount: toNumber(request.amount ?? 0),
        actorId: context.userId,
      });
    }

    return { status: "confirmed" as const };
  });



/** Finance members the head can assign work to. */
export const listFinanceMembers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: canLead } = await context.supabase.rpc("is_finance_lead", {
      _user: context.userId,
    });
    if (!canLead) return [];

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: roleRows } = await supabaseAdmin
      .from("user_roles")
      .select("user_id, role")
      .in("role", ["finance_head", "finance_manager", "finance_executive"]);
    const ids = (roleRows ?? []).map((r: { user_id: string }) => r.user_id);
    if (!ids.length) return [];
    const { data: people } = await supabaseAdmin
      .from("profiles")
      .select("id, full_name, email, designation")
      .in("id", ids);
    return (people ?? []);
  });

