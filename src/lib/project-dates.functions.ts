import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const projectSchema = z.object({ projectId: z.string().uuid() });
export const projectDatePermission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => projectSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: allowed, error } = await context.supabase.rpc("can_set_project_dates", { _user: context.userId, _project: data.projectId });
    if (error) throw new Error(error.message);
    return { allowed: allowed === true };
  });

/** Pending / past completion-date change requests for a project. */
export const listDateRequests = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => projectSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("project_date_requests")
      .select("id, old_date, new_date, reason, status, created_at, decided_at")
      .eq("project_id", data.projectId)
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) throw new Error(error.message);
    return (rows ?? []);
  });

/** Team asks the customer to approve a new completion date. */
export const requestDateChange = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    projectSchema
      .extend({ newDate: z.string().min(8).max(10), reason: z.string().trim().min(3).max(400) })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: ok } = await context.supabase.rpc("can_set_project_dates", {
      _user: context.userId,
      _project: data.projectId,
    });
    if (!ok) throw new Error("Aap is project ki date change request nahi bhej sakte.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin;
    const { data: project } = await admin
      .from("projects")
      .select("id, name, start_date, end_date, customer_user_id")
      .eq("id", data.projectId)
      .maybeSingle();
    if (!project) throw new Error("Project nahi mila.");
    if (!project.end_date) throw new Error("Set the initial completion date first.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.newDate) || (project.start_date && data.newDate < project.start_date)) throw new Error("Completion date must be on or after the start date.");
    if (!project.customer_user_id) throw new Error("Is project ka customer login nahi bana hai.");

    const { data: pending } = await admin
      .from("project_date_requests")
      .select("id")
      .eq("project_id", data.projectId)
      .eq("status", "pending")
      .limit(1);
    if ((pending ?? []).length) throw new Error("Ek request pehle se customer ke paas pending hai.");

    const { error } = await admin.from("project_date_requests").insert({
      project_id: data.projectId,
      requested_by: context.userId,
      old_date: project.end_date,
      new_date: data.newDate,
      reason: data.reason,
    });
    if (error) throw new Error(error.message);

    await admin.from("notifications").insert({
      user_id: project.customer_user_id,
      is_read: false,
      title: "Completion date change request",
      body: `Team ne aapke project ki completion date ${data.newDate} karne ki request bheji hai. Reason: ${data.reason}`,
      link: "/portal",
    });
    await admin.from("project_updates").insert({
      project_id: data.projectId,
      event_type: "end_date_request",
      title: `Completion date change requested → ${data.newDate}`,
      body: data.reason,
      actor_id: context.userId,
      email_sent: false,
      is_internal: true,
    });
    return { ok: true };
  });

/** Customer approves or rejects a date change request. */
export const decideDateRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ requestId: z.string().uuid(), approve: z.boolean() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin;
    const { data: req } = await admin
      .from("project_date_requests")
      .select("id, project_id, new_date, status, requested_by")
      .eq("id", data.requestId)
      .maybeSingle();
    if (!req || req.status !== "pending") throw new Error("Ye request ab pending nahi hai.");
    const { data: project } = await admin
      .from("projects")
      .select("customer_user_id")
      .eq("id", req.project_id)
      .maybeSingle();
    if (project?.customer_user_id !== context.userId) {
      throw new Error("Sirf project ka customer ise approve kar sakta hai.");
    }

    const { error: decisionError } = await admin
      .from("project_date_requests")
      .update({ status: data.approve ? "approved" : "rejected", decided_at: new Date().toISOString() })
      .eq("id", req.id);
    if (decisionError) throw new Error(decisionError.message);
    if (data.approve) {
      const { error: dateError } = await admin.from("projects").update({ end_date: req.new_date }).eq("id", req.project_id);
      if (dateError) {
        await admin.from("project_date_requests").update({ status: "pending", decided_at: null }).eq("id", req.id);
        throw new Error(dateError.message);
      }
    }
    await admin.from("project_updates").insert({
      project_id: req.project_id,
      event_type: "end_date_set",
      title: data.approve
        ? "Completion date updated"
        : "Completion date change declined by customer",
      body: data.approve
        ? `Your project is now planned to be completed by ${req.new_date}.`
        : `Requested date ${req.new_date} was not approved.`,
      actor_id: context.userId,
      email_sent: false,
      is_internal: !data.approve,
    });
    await admin.from("notifications").insert({
      user_id: req.requested_by,
      is_read: false,
      title: data.approve ? "Customer approved new completion date" : "Customer rejected date change",
      body: `Requested date: ${req.new_date}`,
      link: "/projects",
    });
    return { ok: true };
  });
