import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const fileSchema = z.object({
  base64: z.string().min(20).max(14_000_000),
  contentType: z.string().min(3).max(80),
  fileName: z.string().max(160).optional(),
});

const listSchema = z.object({ projectId: z.string().uuid().optional() });

const raiseSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().trim().min(4).max(140),
  details: z.string().trim().max(2000).nullable().optional(),
  files: z.array(fileSchema).max(5).optional(),
});

const attachSchema = z.object({
  escalationId: z.string().uuid(),
  files: z.array(fileSchema).min(1).max(5),
});

const resolveSchema = z.object({
  escalationId: z.string().uuid(),
  note: z.string().trim().max(1000).nullable().optional(),
});

const confirmSchema = z.object({
  escalationId: z.string().uuid(),
  ok: z.boolean(),
  feedback: z.string().trim().max(1000).nullable().optional(),
});

/**
 * Escalations raised by customers from their portal. Reading is governed by
 * RLS: the customer sees their own, the team sees the ones on projects they
 * can see. Writes go through the checks below so nobody gets blanket rights.
 */
export const listEscalations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => listSchema.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    let query = context.supabase
      .from("escalations")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    if (data.projectId) query = query.eq("project_id", data.projectId);
    const { data: rows, error } = await query;
    if (error) throw new Error(error.message);

    const escalationIds = (rows ?? []).map((row) => row.id);
    const { data: attachments, error: attachmentError } = escalationIds.length
      ? await context.supabase
          .from("escalation_attachments")
          .select("id, escalation_id, file_name, content_type, size_bytes, created_at, storage_path")
          .in("escalation_id", escalationIds)
      : { data: [], error: null };
    if (attachmentError) throw new Error(attachmentError.message);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { signedFileUrl } = await import("./escalations.server");

    return Promise.all(
      (rows ?? []).map(async (row) => ({
        ...row,
        attachments: await Promise.all(
          (attachments ?? []).filter((attachment) => attachment.escalation_id === row.id).map(async (a) => ({
            id: a.id,
            file_name: a.file_name,
            content_type: a.content_type,
            size_bytes: a.size_bytes,
            created_at: a.created_at,
            url: await signedFileUrl(supabaseAdmin, a.storage_path),
          })),
        ),
      })),
    );
  });

/** Full "who did what and when" trail, for the customer and the team alike. */
export const listEscalationEvents = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        projectId: z.string().uuid().optional(),
        escalationId: z.string().uuid().optional(),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    let query = context.supabase
      .from("escalation_events")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(500);
    if (data.projectId) query = query.eq("project_id", data.projectId);
    if (data.escalationId) query = query.eq("escalation_id", data.escalationId);
    const { data: rows, error } = await query;
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

/** Customer raises an issue on their own project, with optional screenshots. */
export const raiseEscalation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => raiseSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { logEscalationEvent, storeEscalationFile } = await import(
      "./escalations.server"
    );

    const { data: project } = await supabaseAdmin
      .from("projects")
      .select("id, name, customer_user_id, owner_id")
      .eq("id", data.projectId)
      .maybeSingle();
    if (!project || project.customer_user_id !== userId) {
      throw new Error("You can only raise an issue on your own project.");
    }

    const { data: created, error } = await supabaseAdmin
      .from("escalations")
      .insert({
        project_id: data.projectId,
        raised_by: userId,
        title: data.title,
        details: data.details || null,
        status: "open",
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);

    for (const file of data.files ?? []) {
      const stored = await storeEscalationFile(supabaseAdmin, {
        escalationId: created.id,
        userId,
        file,
      });
      await logEscalationEvent(supabaseAdmin, {
        escalationId: created.id,
        projectId: data.projectId,
        action: "attachment_added",
        note: stored.name,
        actorId: userId,
        actorSide: "customer",
      });
    }

    await logEscalationEvent(supabaseAdmin, {
      escalationId: created.id,
      projectId: data.projectId,
      action: "raised",
      note: data.title,
      actorId: userId,
      actorSide: "customer",
    });

    await supabaseAdmin.from("project_updates").insert({
      project_id: data.projectId,
      event_type: "escalation_raised",
      title: `Issue raised: ${data.title}`,
      body: data.details || null,
      actor_id: userId,
      email_sent: false,
      is_internal: false,
    });

    // Alert everyone involved: owner, team head, members, sales person, super admins.
    try {
      const { data: proj } = await supabaseAdmin
        .from("projects")
        .select("owner_id, department_id, lead_id")
        .eq("id", data.projectId)
        .maybeSingle();
      const ids = new Set<string>();
      if (proj?.owner_id) ids.add(proj.owner_id);
      if (proj?.department_id) {
        const { data: dept } = await supabaseAdmin
          .from("departments")
          .select("head_id")
          .eq("id", proj.department_id)
          .maybeSingle();
        if (dept?.head_id) ids.add(dept.head_id);
      }
      const { data: members } = await supabaseAdmin
        .from("project_members")
        .select("user_id")
        .eq("project_id", data.projectId);
      (members ?? []).forEach((m) => m.user_id && ids.add(m.user_id));
      if (proj?.lead_id) {
        const { data: lead } = await supabaseAdmin
          .from("leads")
          .select("assigned_to")
          .eq("id", proj.lead_id)
          .maybeSingle();
        if (lead?.assigned_to) ids.add(lead.assigned_to);
      }
      const { data: admins } = await supabaseAdmin
        .from("user_roles")
        .select("user_id")
        .eq("role", "super_admin");
      (admins ?? []).forEach((a) => ids.add(a.user_id));
      ids.delete(userId);
      if (ids.size) {
        await supabaseAdmin.from("notifications").insert(
          [...ids].map((uid) => ({
            user_id: uid,
            title: `Customer issue: ${data.title}`,
            body: `${project.name}${data.details ? ` — ${data.details}` : ""}`,
            link: "/escalations",
            is_read: false,
          })),
        );
      }
    } catch {
      // never block the customer's issue on a notification failure
    }

    return { ok: true, id: created.id };
  });

/** Adds more files to an existing issue — customer or project team. */
export const addEscalationFiles = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => attachSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    // RLS: the row is only readable by the customer or the project's team.
    const { data: escalation } = await supabase
      .from("escalations")
      .select("id, project_id, raised_by, status")
      .eq("id", data.escalationId)
      .maybeSingle();
    if (!escalation) throw new Error("This issue is not visible to you.");
    if (escalation.status === "closed") {
      throw new Error("This issue is closed — files can no longer be added.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { logEscalationEvent, storeEscalationFile } = await import(
      "./escalations.server"
    );

    for (const file of data.files) {
      const stored = await storeEscalationFile(supabaseAdmin, {
        escalationId: escalation.id,
        userId,
        file,
      });
      await logEscalationEvent(supabaseAdmin, {
        escalationId: escalation.id,
        projectId: escalation.project_id,
        action: "attachment_added",
        note: stored.name,
        actorId: userId,
        actorSide: escalation.raised_by === userId ? "customer" : "team",
      });
    }

    return { ok: true, count: data.files.length };
  });

/** A team member marks the issue fixed — the customer still has to confirm. */
export const resolveEscalation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => resolveSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    // RLS on the read guarantees this row belongs to a project the user can see.
    const { data: escalation } = await supabase
      .from("escalations")
      .select("id, project_id, title, status, raised_by")
      .eq("id", data.escalationId)
      .maybeSingle();
    if (!escalation) throw new Error("This issue is not visible to you.");
    if (escalation.raised_by === userId) {
      throw new Error("The customer who raised the issue cannot resolve it.");
    }
    if (escalation.status === "closed") {
      throw new Error("This issue is already closed by the customer.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("escalations")
      .update({
        status: "resolved",
        resolved_by: userId,
        resolution_note: data.note || null,
        resolved_at: new Date().toISOString(),
      })
      .eq("id", data.escalationId);
    if (error) throw new Error(error.message);

    const { actorLabel, logEscalationEvent } = await import("./escalations.server");
    const actorName = await actorLabel(supabaseAdmin, userId);

    await logEscalationEvent(supabaseAdmin, {
      escalationId: escalation.id,
      projectId: escalation.project_id,
      action: "resolved",
      note: data.note || null,
      actorId: userId,
      actorName,
      actorSide: "team",
    });

    const { recordProjectUpdate } = await import("./project-updates.server");
    await recordProjectUpdate(supabaseAdmin, {
      projectId: escalation.project_id,
      eventType: "escalation_resolved",
      title: `Issue marked resolved: ${escalation.title}`,
      body: `${actorName || "Our team"} says this is fixed${
        data.note ? ` — ${data.note}` : ""
      }. Please confirm it in your portal so we can close it.`,
      actorId: userId,
    });

    return { ok: true };
  });

/** Only the customer can close the loop: OK closes it, otherwise it reopens. */
export const confirmEscalation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => confirmSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: escalation } = await supabaseAdmin
      .from("escalations")
      .select("id, project_id, title, status, raised_by")
      .eq("id", data.escalationId)
      .maybeSingle();
    if (!escalation || escalation.raised_by !== userId) {
      throw new Error("Only the customer who raised this issue can confirm it.");
    }
    if (escalation.status !== "resolved") {
      throw new Error("Wait for the team to mark this issue resolved first.");
    }

    const { error } = await supabaseAdmin
      .from("escalations")
      .update(
        data.ok
          ? {
              status: "closed",
              closed_at: new Date().toISOString(),
              customer_feedback: data.feedback || null,
            }
          : {
              status: "open",
              resolved_at: null,
              resolved_by: null,
              customer_feedback: data.feedback || null,
            },
      )
      .eq("id", data.escalationId);
    if (error) throw new Error(error.message);

    const { logEscalationEvent } = await import("./escalations.server");
    await logEscalationEvent(supabaseAdmin, {
      escalationId: escalation.id,
      projectId: escalation.project_id,
      action: data.ok ? "closed_by_customer" : "reopened_by_customer",
      note: data.feedback || null,
      actorId: userId,
      actorSide: "customer",
    });

    await supabaseAdmin.from("project_updates").insert({
      project_id: escalation.project_id,
      event_type: data.ok ? "escalation_closed" : "escalation_reopened",
      title: data.ok
        ? `Customer confirmed OK: ${escalation.title}`
        : `Customer reopened: ${escalation.title}`,
      body: data.feedback || null,
      actor_id: userId,
      email_sent: false,
      is_internal: false,
    });

    return { ok: true, status: data.ok ? "closed" : "open" };
  });
