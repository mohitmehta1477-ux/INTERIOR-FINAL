import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { toNumber } from "@/lib/checked";

/** The site address the request came in on, for links sent to the customer. */
function originOf() {
  return new URL(getRequest().url).origin;
}

const raiseSchema = z.object({
  projectId: z.string().uuid(),
  amount: z.number().nonnegative(),
  method: z.enum(["online", "cash"]),
  projectPaymentId: z.string().uuid().nullable().optional(),
  note: z.string().max(500).nullable().optional(),
});

/**
 * Sales / project owner raises a collection request for the amount they still
 * need to collect. The amount can never exceed the project's pending balance
 * (total − advance − already received − amounts already under verification).
 */
export const raiseCollectionRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => raiseSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: canManage } = await context.supabase.rpc("can_manage_project", {
      _user: context.userId,
      _project: data.projectId,
    });
    if (!canManage) throw new Error("You cannot raise a request for this project.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: project } = await supabaseAdmin
      .from("projects")
      .select(
        "id, name, lead_id, quotation_id, customer_name, customer_email, total_amount, advance_paid",
      )
      .eq("id", data.projectId)
      .maybeSingle();
    if (!project) throw new Error("Project not found.");
    if (!project.quotation_id) throw new Error("This project has no quotation linked.");

    const { data: stages } = await supabaseAdmin
      .from("project_payments")
      .select("amount, status")
      .eq("project_id", project.id);
    const received = (stages ?? [])
      .filter((s) => s.status === "paid")
      .reduce((sum: number, s) => sum + toNumber(s.amount ?? 0), 0);

    const { data: openRows } = await supabaseAdmin
      .from("payment_requests")
      .select("amount")
      .eq("project_id", project.id)
      .in("status", ["pending", "assigned"]);
    const underVerification = (openRows ?? []).reduce(
      (sum: number, r) => sum + toNumber(r.amount ?? 0),
      0,
    );

    const { data: moneyAllowed } = await context.supabase.rpc("can_read_project_money", { _user: context.userId, _project: data.projectId });
    if (!moneyAllowed && !data.projectPaymentId) throw new Error("Choose a quotation payment stage.");
    if (data.projectPaymentId) {
      const { data: stage, error: stageError } = await supabaseAdmin.from("project_payments").select("id, amount, status").eq("id", data.projectPaymentId).eq("project_id", project.id).maybeSingle();
      if (stageError || !stage || stage.status === "paid") throw new Error("Payment stage is not available.");
      const { data: openStage } = await supabaseAdmin.from("payment_requests").select("id").eq("project_payment_id", stage.id).in("status", ["pending", "assigned"]).limit(1);
      if (openStage?.length) throw new Error("A request for this stage is already pending.");
      data.amount = toNumber(stage.amount);
    }

    const pending =
      toNumber(project.total_amount ?? 0) -
      toNumber(project.advance_paid ?? 0) -
      received -
      underVerification;

    if (pending <= 0) {
      throw new Error("Nothing is pending on this project right now.");
    }
    if (data.amount > pending + 0.5) {
      throw new Error(
        moneyAllowed ? `You can request at most ₹${Math.round(pending).toLocaleString("en-IN")} — that is the pending amount.` : "This stage cannot be requested while another payment is under verification.",
      );
    }

    const { newPaymentToken, paymentLinkFor, sendPaymentLinkEmail } = await import(
      "./payment-links.server"
    );
    const token = newPaymentToken();

    const { data: created, error } = await supabaseAdmin
      .from("payment_requests")
      .insert({
        quotation_id: project.quotation_id,
        lead_id: project.lead_id,
        project_id: project.id,
        project_payment_id: data.projectPaymentId ?? null,
        purpose: "balance",
        customer_name: project.customer_name ?? "Customer",
        customer_email: project.customer_email,
        amount: data.amount,
        method: data.method,
        status: "pending",
        customer_note: data.note?.trim() || null,
        requested_by: context.userId,
        public_token: token,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);

    const { actorIdentity, logPaymentEvent, routeToFinanceHead } = await import(
      "./payment-events.server"
    );
    const raiser = await actorIdentity(supabaseAdmin, context.userId);
    await logPaymentEvent(supabaseAdmin, {
      paymentRequestId: created.id,
      projectId: project.id,
      quotationId: project.quotation_id,
      action: "request_raised",
      amount: data.amount,
      note: data.note?.trim() || `Collection request raised for ${project.name}.`,
      actorId: context.userId,
      actorName: raiser.name,
      actorEmail: raiser.email,
      actorSide: "team",
    });

    const link = paymentLinkFor(originOf(), token);
    let emailed = false;
    if (project.customer_email) {
      emailed = await sendPaymentLinkEmail({
        to: project.customer_email,
        name: project.customer_name,
        amount: data.amount,
        link,
        note: data.note?.trim() || null,
        projectName: project.name,
      });
      if (emailed) {
        await supabaseAdmin
          .from("payment_requests")
          .update({ link_sent_at: new Date().toISOString() })
          .eq("id", created.id);
      }
      await logPaymentEvent(supabaseAdmin, {
        paymentRequestId: created.id,
        projectId: project.id,
        action: emailed ? "link_emailed" : "link_email_failed",
        amount: data.amount,
        note: emailed
          ? `Payment link emailed to ${project.customer_email}.`
          : `Could not email ${project.customer_email} — share the link manually.`,
        actorId: context.userId,
        actorName: raiser.name,
        actorEmail: raiser.email,
        actorSide: "team",
      });
    }

    await routeToFinanceHead(supabaseAdmin, {
      paymentRequestId: created.id,
      projectId: project.id,
      quotationId: project.quotation_id,
      amount: data.amount,
      customerName: project.customer_name,
      reason: `Balance collection raised on ${project.name}.`,
    });


    return {
      ok: true,
      pendingAfter: moneyAllowed ? pending - data.amount : 0,
      requestId: created.id,
      link: moneyAllowed ? link : null,
      emailed,
    };
  });

/** Pending balance + open collection requests for one project. */
export const getProjectCollection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ projectId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: visible } = await context.supabase.rpc("can_see_project", { _user: context.userId, _project: data.projectId });
    if (!visible) throw new Error("Project not accessible.");
    const { data: moneyAllowed } = await context.supabase.rpc("can_read_project_money", { _user: context.userId, _project: data.projectId });
    if (!moneyAllowed) return { pending: 0, underVerification: 0, requests: [] };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: project, error } = await supabaseAdmin
      .from("projects")
      .select("id, total_amount, advance_paid")
      .eq("id", data.projectId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!project) return null;

    const { data: stages } = await context.supabase
      .from("project_payments")
      .select("amount, status")
      .eq("project_id", data.projectId);
    const received = (stages ?? [])
      .filter((s) => s.status === "paid")
      .reduce((sum: number, s) => sum + toNumber(s.amount ?? 0), 0);

    const { data: rows } = await supabaseAdmin
      .from("payment_requests")
      .select(
        "id, amount, method, status, created_at, notes, public_token, link_sent_at, customer_email, proof_path, project_payment_id",
      )
      .eq("project_id", data.projectId)
      .eq("purpose", "balance")
      .order("created_at", { ascending: false });

    const open = (rows ?? []).filter((r) =>
      ["pending", "assigned"].includes(r.status),
    );
    const underVerification = open.reduce(
      (sum: number, r) => sum + toNumber(r.amount ?? 0),
      0,
    );

    return {
      pending:
        toNumber(project.total_amount ?? 0) -
        toNumber(project.advance_paid ?? 0) -
        received -
        underVerification,
      underVerification,
      requests: (rows ?? []).slice(0, 10),
    };
  });
