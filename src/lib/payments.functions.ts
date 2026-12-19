import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { toNumber } from "@/lib/checked";

const listSchema = z.object({ projectId: z.string().uuid() });

const addSchema = z.object({
  projectId: z.string().uuid(),
  stage: z.string().min(2).max(120),
  amount: z.number().min(0),
  dueDate: z.string().nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
});

const markSchema = z.object({
  paymentId: z.string().uuid(),
  paid: z.boolean(),
  reference: z.string().max(120).nullable().optional(),
});

const removeSchema = z.object({ paymentId: z.string().uuid() });

/** Payment stages for one project. RLS decides who may read them. */
export const listProjectPayments = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => listSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: moneyAllowed } = await context.supabase.rpc("can_read_project_money", { _user: context.userId, _project: data.projectId });
    if (!moneyAllowed) return [];
    const { data: rows, error } = await context.supabase
      .from("project_payments")
      .select("*")
      .eq("project_id", data.projectId)
      .order("due_date", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

/** Delivery team adds a balance-payment stage tied to work progress. */
export const addProjectPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => addSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: project, error: projectError } = await supabase
      .from("projects")
      .select("id")
      .eq("id", data.projectId)
      .maybeSingle();
    if (projectError) throw new Error(projectError.message);
    if (!project) throw new Error("Project not found or not visible to you.");

    const { data: moneyAllowed } = await supabase.rpc("can_read_project_money", { _user: userId, _project: data.projectId });
    if (!moneyAllowed) throw new Error("Only Finance may edit payment stages.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: financials, error: financialError } = await supabaseAdmin.from("projects").select("total_amount, advance_paid").eq("id", project.id).single();
    if (financialError) throw new Error(financialError.message);

    const { data: existing, error: existingError } = await supabase
      .from("project_payments")
      .select("amount")
      .eq("project_id", data.projectId);
    if (existingError) throw new Error(existingError.message);

    const scheduled = (existing ?? []).reduce((s, r) => s + toNumber(r.amount ?? 0), 0);
    const balance =
      toNumber(financials.total_amount ?? 0) - toNumber(financials.advance_paid ?? 0) - scheduled;
    if (data.amount > balance + 0.5) {
      throw new Error(
        `Only ₹${Math.max(0, Math.round(balance)).toLocaleString("en-IN")} of this project is still unscheduled.`,
      );
    }

    const { error } = await supabase.from("project_payments").insert({
      project_id: data.projectId,
      stage: data.stage,
      amount: data.amount,
      due_date: data.dueDate || null,
      notes: data.notes || null,
      created_by: userId,
      status: "pending",
    });
    if (error) throw new Error(error.message);

    const { recordProjectUpdate } = await import("./project-updates.server");
    await recordProjectUpdate(supabase, {
      projectId: data.projectId,
      eventType: "payment_stage_added",
      title: "New payment stage added",
      body: `Stage "${data.stage}" has been scheduled${data.dueDate ? ` for ${data.dueDate}` : ""}.`,
      amount: data.amount,
      actorId: userId,
    });
    return { ok: true };
  });

/** Mark a stage received (or undo it) once the work for that stage is done. */
export const setProjectPaymentStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => markSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: row, error } = await supabase
      .from("project_payments")
      .update(
        data.paid
          ? {
              status: "paid",
              paid_at: new Date().toISOString(),
              recorded_by: userId,
              reference: data.reference || null,
            }
          : { status: "pending", paid_at: null, recorded_by: null, reference: null },
      )
      .eq("id", data.paymentId)
      .select("project_id, stage, amount")
      .maybeSingle();
    if (error) throw new Error(error.message);

    if (row) {
      const { recordProjectUpdate } = await import("./project-updates.server");
      await recordProjectUpdate(supabase, {
        projectId: row.project_id,
        eventType: data.paid ? "payment_received" : "payment_reverted",
        title: data.paid ? "Payment received" : "Payment marked pending",
        body: data.paid
          ? `We have received the payment for "${row.stage}". Thank you!`
          : `The payment for "${row.stage}" is marked pending again.`,
        amount: toNumber(row.amount ?? 0),
        actorId: userId,
      });
    }
    return { ok: true };
  });

/** Remove a stage that has not been received yet. */
export const deleteProjectPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => removeSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("project_payments")
      .delete()
      .eq("id", data.paymentId)
      .eq("status", "pending");
    if (error) throw new Error(error.message);
    return { ok: true };
  });

const datesSchema = z.object({
  projectId: z.string().uuid(),
  endDate: z.string().nullable().optional(),
  startDate: z.string().optional(),
});

/** Designer / delivery team sets the expected completion date. Start date is locked. */
export const setProjectEndDate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => datesSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: allowed, error: permissionError } = await context.supabase.rpc("can_set_project_dates", { _user: context.userId, _project: data.projectId });
    if (permissionError || !allowed) throw new Error("Only the assigned Site Engineer can set execution dates.");
    const { data: current } = await context.supabase
      .from("projects")
      .select("end_date, start_date, parent_project_id")
      .eq("id", data.projectId)
      .maybeSingle();
    if (current?.end_date) {
      throw new Error(
        "Completion date lock ho chuki hai. Badalne ke liye customer ko request bhejiye.",
      );
    }
    if (!data.endDate) throw new Error("Completion date chuniye.");
    if (!current) throw new Error("Project not found.");
    const start = current.parent_project_id ? data.startDate || current.start_date : current.start_date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.endDate) || (start && data.endDate < start)) throw new Error("Completion date must be on or after the start date.");
    if (current.parent_project_id && (!start || !/^\d{4}-\d{2}-\d{2}$/.test(start))) throw new Error("Choose a start date.");
    const { error } = await context.supabase
      .from("projects")
      .update({ end_date: data.endDate, ...(current.parent_project_id ? { start_date: start } : {}) })
      .eq("id", data.projectId);
    if (error) throw new Error(error.message);

    const { recordProjectUpdate } = await import("./project-updates.server");
    await recordProjectUpdate(context.supabase, {
      projectId: data.projectId,
      eventType: "end_date_set",
      title: data.endDate ? "Completion date updated" : "Completion date cleared",
      body: data.endDate
        ? `Your project is planned to be completed by ${data.endDate}.`
        : "The planned completion date has been removed and will be updated soon.",
      actorId: context.userId,
    });
    return { ok: true };
  });

/** Timeline of everything that happened on a project. */
export const listProjectUpdates = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    listSchema.extend({ customerView: z.boolean().optional() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    let query = context.supabase
      .from("project_updates")
      .select("id, event_type, title, body, amount, email_sent, created_at, actor_id, is_internal")
      .eq("project_id", data.projectId);
    if (data.customerView) query = query.eq("is_internal", false);
    const { data: rows, error } = await query
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    return rows ?? [];
  });


/**
 * The one stage the project is currently sitting on, plus the finance
 * approval state for it. Used for the "current stage" indicator so the
 * whole history stays visible while the active step is unmistakable.
 */
export const getActivePaymentStage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => listSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: moneyAllowed } = await context.supabase.rpc("can_read_project_money", { _user: context.userId, _project: data.projectId });
    if (!moneyAllowed) return { totalStages: 0, paidStages: 0, active: null, approval: null };
    const { data: stages, error } = await context.supabase
      .from("project_payments")
      .select("id, stage, amount, due_date, status, paid_at")
      .eq("project_id", data.projectId)
      .order("due_date", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);

    const all = stages ?? [];
    const active = all.find((s) => s.status !== "paid") ?? null;
    const paidCount = all.filter((s) => s.status === "paid").length;

    let approval: {
      requestId: string;
      status: string;
      amount: number;
      assignedTo: string | null;
      assignedName: string | null;
    } | null = null;

    if (active) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: req } = await supabaseAdmin
        .from("payment_requests")
        .select("id, status, amount, assigned_to")
        .eq("project_payment_id", active.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (req) {
        let assignedName: string | null = null;
        if (req.assigned_to) {
          const { data: p } = await supabaseAdmin
            .from("profiles")
            .select("full_name")
            .eq("id", req.assigned_to)
            .maybeSingle();
          assignedName = p?.full_name ?? null;
        }
        approval = {
          requestId: req.id,
          status: req.status,
          amount: toNumber(req.amount ?? 0),
          assignedTo: req.assigned_to ?? null,
          assignedName,
        };
      }
    }

    return {
      totalStages: all.length,
      paidStages: paidCount,
      active: active
        ? {
            id: active.id,
            stage: active.stage,
            amount: toNumber(active.amount ?? 0),
            dueDate: active.due_date,
            status: active.status,
          }
        : null,
      approval,
    };
  });
