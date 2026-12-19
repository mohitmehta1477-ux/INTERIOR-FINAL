import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { toNumber } from "@/lib/checked";
import { paymentQrSettings } from "@/lib/json-shapes";

const tokenSchema = z.object({ token: z.string().min(10).max(120) });

const paySchema = z.object({
  token: z.string().min(10).max(120),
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

/** Public: what the customer sees on /pay/:token. No auth, token is the secret. */
export const getPaymentLink = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => tokenSchema.parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: request } = await supabaseAdmin
      .from("payment_requests")
      .select(
        "id, amount, method, status, customer_name, customer_note, notes, created_at, confirmed_at, proof_path, project_id",
      )
      .eq("public_token", data.token)
      .maybeSingle();
    if (!request) return null;

    // "Customer opened the link" is logged once per day so the trail stays
    // readable even when the page is refreshed.
    const { logPaymentEvent } = await import("./payment-events.server");
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: seen } = await supabaseAdmin
      .from("payment_events")
      .select("id")
      .eq("payment_request_id", request.id)
      .eq("action", "link_opened")
      .gte("created_at", dayAgo)
      .limit(1)
      .maybeSingle();
    if (!seen) {
      await logPaymentEvent(supabaseAdmin, {
        paymentRequestId: request.id,
        projectId: request.project_id,
        action: "link_opened",
        amount: toNumber(request.amount ?? 0),
        note: "The customer opened the payment page.",
        actorName: request.customer_name,
        actorSide: "customer",
      });
    }

    let projectName: string | null = null;
    if (request.project_id) {
      const { data: project } = await supabaseAdmin
        .from("projects")
        .select("name")
        .eq("id", request.project_id)
        .maybeSingle();
      projectName = project?.name ?? null;
    }

    const { data: settingRow } = await supabaseAdmin
      .from("app_settings")
      .select("value")
      .eq("key", "payment_qr")
      .maybeSingle();
    const settings = paymentQrSettings(settingRow?.value);
    let qrUrl: string | null = null;
    if (settings.qr_path) {
      const { data: signed } = await supabaseAdmin.storage
        .from("payment-proofs")
        .createSignedUrl(settings.qr_path, 60 * 60);
      qrUrl = signed?.signedUrl ?? null;
    }

    return {
      amount: toNumber(request.amount ?? 0),
      status: request.status,
      method: request.method,
      customerName: request.customer_name,
      customerNote: request.customer_note,
      financeNote: request.notes,
      projectName,
      hasProof: Boolean(request.proof_path),
      createdAt: request.created_at,
      confirmedAt: request.confirmed_at,
      upiId: settings.upi_id,
      instructions: settings.instructions,
      qrUrl,
    };
  });

/** Public: the customer tells us they paid and uploads the screenshot. */
export const submitPaymentLinkProof = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => paySchema.parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: request } = await supabaseAdmin
      .from("payment_requests")
      .select("id, status, quotation_id, lead_id, customer_name, project_id")
      .eq("public_token", data.token)
      .maybeSingle();
    if (!request) throw new Error("This payment link is not valid.");
    if (request.status === "confirmed") throw new Error("This payment is already confirmed.");
    if (data.method === "online" && !data.proof) {
      throw new Error("Please attach the payment screenshot.");
    }

    let proofPath: string | null = null;
    if (data.proof) {
      const { decodeBase64, extensionFor } = await import("./escalations.server");
      const ext = extensionFor(data.proof.contentType, data.proof.fileName);
      proofPath = `proofs/link-${request.id}-${Date.now()}.${ext}`;
      const { error: uploadError } = await supabaseAdmin.storage
        .from("payment-proofs")
        .upload(proofPath, decodeBase64(data.proof.base64), {
          contentType: data.proof.contentType,
          upsert: true,
        });
      if (uploadError) throw new Error(uploadError.message);
    }

    const { error } = await supabaseAdmin
      .from("payment_requests")
      .update({
        method: data.method,
        status: "pending",
        proof_path: proofPath ?? null,
        customer_note: data.note?.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", request.id);
    if (error) throw new Error(error.message);

    const { logPaymentEvent, routeToFinanceHead } = await import("./payment-events.server");
    const { data: full } = await supabaseAdmin
      .from("payment_requests")
      .select("amount, customer_email")
      .eq("id", request.id)
      .maybeSingle();

    await logPaymentEvent(supabaseAdmin, {
      paymentRequestId: request.id,
      projectId: request.project_id,
      quotationId: request.quotation_id,
      action: data.method === "online" ? "proof_submitted" : "cash_declared",
      amount: toNumber(full?.amount ?? 0),
      note:
        data.note?.trim() ||
        (data.method === "online"
          ? "Payment screenshot uploaded from the payment link."
          : "Customer says the amount was handed over in cash."),
      actorName: request.customer_name,
      actorEmail: full?.customer_email ?? null,
      actorSide: "customer",
    });

    await routeToFinanceHead(supabaseAdmin, {
      paymentRequestId: request.id,
      projectId: request.project_id,
      quotationId: request.quotation_id,
      amount: toNumber(full?.amount ?? 0),
      customerName: request.customer_name,
      reason: "The customer submitted a payment through the payment link.",
    });

    await supabaseAdmin.from("audit_logs").insert({
      actor_id: null,
      entity_type: "lead",
      entity_id: request.lead_id,
      entity_label: request.customer_name,
      action:
        data.method === "online" ? "payment_proof_submitted" : "cash_payment_requested",
      field_name: "payment_link",
      old_value: null,
      new_value: data.method,
    });

    return { ok: true, method: data.method };
  });

/** Team: (re)send the payment link email for an existing collection request. */
export const resendPaymentLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ requestId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: request } = await supabaseAdmin
      .from("payment_requests")
      .select("id, amount, project_id, customer_name, customer_email, public_token, customer_note")
      .eq("id", data.requestId)
      .maybeSingle();
    if (!request) throw new Error("Request not found.");
    if (!request.project_id) throw new Error("This request is not linked to a project.");

    const { data: canManage } = await context.supabase.rpc("can_manage_project", {
      _user: context.userId,
      _project: request.project_id,
    });
    if (!canManage) throw new Error("You cannot send links for this project.");
    const { data: moneyAllowed } = await context.supabase.rpc("can_read_project_money", { _user: context.userId, _project: request.project_id });
    if (!moneyAllowed) throw new Error("Delivery teams may raise stage requests, but cannot access payment links.");

    const { newPaymentToken, paymentLinkFor, sendPaymentLinkEmail } = await import(
      "./payment-links.server"
    );

    let token = request.public_token;
    if (!token) {
      token = newPaymentToken();
      const { error } = await supabaseAdmin
        .from("payment_requests")
        .update({ public_token: token })
        .eq("id", request.id);
      if (error) throw new Error(error.message);
    }

    const { data: project } = await supabaseAdmin
      .from("projects")
      .select("name")
      .eq("id", request.project_id)
      .maybeSingle();

    const link = paymentLinkFor(new URL(getRequest().url).origin, token);
    let emailed = false;
    if (request.customer_email) {
      emailed = await sendPaymentLinkEmail({
        to: request.customer_email,
        name: request.customer_name,
        amount: toNumber(request.amount ?? 0),
        link,
        note: request.customer_note,
        projectName: project?.name ?? null,
      });
      if (emailed) {
        await supabaseAdmin
          .from("payment_requests")
          .update({ link_sent_at: new Date().toISOString() })
          .eq("id", request.id);
      }
    }

    return { ok: true, link, emailed };
  });
