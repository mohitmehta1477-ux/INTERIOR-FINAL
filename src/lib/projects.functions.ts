import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isFilledString } from "@/lib/checked";
import { type DbClient } from "@/lib/db-client";

const listSchema = z.object({ projectId: z.string().uuid() });

export const NO_HANDOVER_PERMISSION =
  "You don't have permission to hand over this project — only the current owner, project members' managers, the team head, or an admin can.";

/** Throws a readable error unless the caller may manage this project. */
async function assertCanManage(
  supabase: DbClient,
  userId: string,
  projectId: string,
) {
  const { data: allowed, error } = await supabase.rpc("can_manage_project", {
    _user: userId,
    _project: projectId,
  });
  if (error || !allowed) throw new Error(NO_HANDOVER_PERMISSION);
}

const assignSchema = z.object({
  projectId: z.string().uuid(),
  departmentId: z.string().uuid().nullable(),
  ownerId: z.string().uuid().nullable(),
  extraMemberIds: z.array(z.string().uuid()).max(30).optional(),
  note: z.string().max(400).nullable().optional(),
});

/** Full handover history: who moved the project to which team/person, and when. */
export const listProjectAssignments = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => listSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("project_assignments")
      .select("*")
      .eq("project_id", data.projectId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

/**
 * Allowed handover targets for the signed-in user: every team, with the people
 * he may hand the project to (other teams = only that team's head, own team =
 * all active members). Super admins see everybody.
 */
export const listHandoverTargets = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => listSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: project } = await context.supabase.from("projects").select("parent_project_id").eq("id", data.projectId).maybeSingle();
    if (!project) return { superAdmin: false, ownDepartmentId: null, departments: [] };
    const { handoverTargets, executionTargets } = await import("./handover.server");
    if (project.parent_project_id) return executionTargets(context.supabase, context.userId, data.projectId);
    return handoverTargets(context.supabase, context.userId);
  });


/**
 * Hands a project over to another team / person. Every hop is written to the
 * handover history and to the internal timeline with the actor and time.
 */
export const assignProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => assignSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: execution } = await supabase.from("projects").select("parent_project_id, department_id").eq("id", data.projectId).maybeSingle();
    if (execution?.parent_project_id) {
      const { executionTargets } = await import("./handover.server");
      const targets = await executionTargets(supabase, userId, data.projectId);
      const people = targets.departments.flatMap((d: { people: { id: string }[] }) => d.people);
      if (data.departmentId !== execution.department_id || !data.ownerId || !people.some((p: { id: string }) => p.id === data.ownerId) || (data.extraMemberIds ?? []).some((id) => !people.some((p: { id: string }) => p.id === id))) {
        throw new Error("Only Construction Head can assign this project to active Site Engineers.");
      }
    }

    await assertCanManage(supabase, userId, data.projectId);
    const { canHandover } = await import("./handover.server");
    if (!(await canHandover(supabase, userId))) {
      throw new Error("Project sirf team head ya super admin hi aage assign kar sakte hain.");
    }

    // Cross-team handovers go to that team's head only; inside your own team
    // any active member is fine. Super admins are unrestricted.
    const { assertHandoverTarget } = await import("./handover.server");
    await assertHandoverTarget(supabase, userId, data.departmentId, data.ownerId);
    const extras = Array.from(new Set(data.extraMemberIds ?? [])).filter(
      (id) => id !== data.ownerId,
    );
    for (const id of extras) {
      await assertHandoverTarget(supabase, userId, data.departmentId, id);
    }

    const { data: project, error: readError } = await supabase
      .from("projects")
      .select("id, name, department_id, owner_id")
      .eq("id", data.projectId)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!project) throw new Error("Project not found or not visible to you.");

    // Extra people ticked together with the owner join as project members.
    for (const id of extras) {
      const { error: mErr } = await supabase.from("project_members").insert({
        project_id: data.projectId,
        user_id: id,
        role_note: "Assigned in handover",
        added_by: userId,
      });
      if (mErr && mErr.code !== "23505") throw new Error(mErr.message);
    }

    if (
      project.department_id === data.departmentId &&
      project.owner_id === data.ownerId
    ) {
      return { ok: true, unchanged: extras.length === 0 };
    }

    // Keep the outgoing chain on the project: the current owner and the person
    // doing the handover stay members, so a head never loses sight of work he
    // passed down. Done BEFORE the ownership change, while the actor still has
    // manage rights on the project.
    const retain = [project.owner_id, userId].filter(
      (id): id is string => Boolean(id) && id !== data.ownerId,
    );
    for (const id of Array.from(new Set(retain))) {
      const { error: memberError } = await supabase.from("project_members").insert({
        project_id: data.projectId,
        user_id: id,
        role_note: id === project.owner_id ? "Handed over from" : "Handover by",
        added_by: userId,
      });
      // 23505 = already a member, which is exactly what we want.
      if (memberError && memberError.code !== "23505") {
        throw new Error(memberError.message);
      }
    }

    const { error: updateError } = await supabase
      .from("projects")
      .update({ department_id: data.departmentId, owner_id: data.ownerId })
      .eq("id", data.projectId);
    if (updateError) throw new Error(updateError.message);


    const { error: logError } = await supabase.from("project_assignments").insert({
      project_id: data.projectId,
      from_department_id: project.department_id,
      from_owner_id: project.owner_id,
      to_department_id: data.departmentId,
      to_owner_id: data.ownerId,
      note: data.note || null,
      actor_id: userId,
    });
    if (logError) throw new Error(logError.message);

    const names = await supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", [data.ownerId, project.owner_id, userId].filter(isFilledString));
    const nameOf = (id: string | null) =>
      (names.data ?? []).find((p) => p.id === id)?.full_name || "Unassigned";

    const { data: depts } = await supabase
      .from("departments")
      .select("id, name")
      .in("id", [data.departmentId, project.department_id].filter(isFilledString));
    const deptOf = (id: string | null) =>
      (depts ?? []).find((d) => d.id === id)?.name || "No team";

    await supabase.from("project_updates").insert({
      project_id: data.projectId,
      event_type: "assigned",
      title: `Handed over to ${deptOf(data.departmentId)} · ${nameOf(data.ownerId)}`,
      body: `${nameOf(userId)} moved this project from ${deptOf(project.department_id)} · ${nameOf(
        project.owner_id,
      )}${data.note ? ` — ${data.note}` : ""}.`,
      actor_id: userId,
      email_sent: false,
      is_internal: true,
    });

    const { data: assignee } = await supabase
      .from("profiles")
      .select("full_name, phone, designation")
      .eq("id", data.ownerId ?? "00000000-0000-0000-0000-000000000000")
      .maybeSingle();

    if (data.ownerId && assignee) {
      const { emailProjectTeamToCustomer } = await import("./project-team.server");
      await emailProjectTeamToCustomer(supabase, {
        projectId: data.projectId,
        headline: "Your project has a new point of contact",
        intro: "your project is now being handled by:",
        people: [
          {
            name: assignee.full_name || "Your project manager",
            phone: assignee.phone ?? null,
            designation: assignee.designation ?? null,
          },
        ],
      });
    }

    return { ok: true, unchanged: false as const };
  });

const memberSchema = z.object({
  projectId: z.string().uuid(),
  userId: z.string().uuid(),
  roleNote: z.string().max(120).nullable().optional(),
});

const removeMemberSchema = z.object({ memberId: z.string().uuid() });

/** Can the signed-in user hand this project over / change its team? */
export const canManageProject = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => listSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: ok } = await context.supabase.rpc("can_manage_project", {
      _user: context.userId,
      _project: data.projectId,
    });
    const { canHandover } = await import("./handover.server");
    const { data: project } = await context.supabase.from("projects").select("parent_project_id").eq("id", data.projectId).maybeSingle();
    const { data: executionHead } = project?.parent_project_id ? await context.supabase.rpc("is_construction_head", { _user: context.userId, _project: data.projectId }) : { data: false };
    const head = project?.parent_project_id ? Boolean(executionHead) : ok ? await canHandover(context.supabase, context.userId) : false;
    return { canManage: Boolean(ok), canHandover: head };
  });

/** Everyone working on this project (multi-user projects). */
export const listProjectMembers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => listSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("project_members")
      .select("*")
      .eq("project_id", data.projectId)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

/** Adds a colleague to the project and mails the customer their contact card. */
export const addProjectMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => memberSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    await assertCanManage(supabase, userId, data.projectId);

    const { error } = await supabase.from("project_members").insert({
      project_id: data.projectId,
      user_id: data.userId,
      role_note: data.roleNote || null,
      added_by: userId,
    });
    if (error) {
      throw new Error(
        error.code === "23505"
          ? "That person is already on this project."
          : error.message,
      );
    }

    const { data: person } = await supabase
      .from("profiles")
      .select("full_name, phone, designation")
      .eq("id", data.userId)
      .maybeSingle();

    await supabase.from("project_updates").insert({
      project_id: data.projectId,
      event_type: "member_added",
      title: `${person?.full_name || "A team member"} joined the project team`,
      body: data.roleNote ? `Role: ${data.roleNote}` : null,
      actor_id: userId,
      email_sent: false,
      is_internal: true,
    });

    if (person) {
      const { emailProjectTeamToCustomer } = await import("./project-team.server");
      await emailProjectTeamToCustomer(supabase, {
        projectId: data.projectId,
        headline: "A new member joined your project team",
        intro: "the following person has joined the team working on your project:",
        people: [
          {
            name: person.full_name || "Team member",
            phone: person.phone ?? null,
            designation: person.designation ?? null,
            roleNote: data.roleNote ?? null,
          },
        ],
      });
    }

    return { ok: true };
  });

/** Removes someone from the project team. */
export const removeProjectMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => removeMemberSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: member } = await supabase
      .from("project_members")
      .select("project_id")
      .eq("id", data.memberId)
      .maybeSingle();
    if (!member) throw new Error("That team member is no longer on this project.");

    await assertCanManage(supabase, userId, member.project_id);

    const { error } = await supabase
      .from("project_members")
      .delete()
      .eq("id", data.memberId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/**
 * Customer-controlled email preference. Only the project's own customer may
 * flip this, so customers never get blanket update rights on the project row.
 */
export const setProjectNotificationPref = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ projectId: z.string().uuid(), notify: z.boolean() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: project, error: readError } = await supabaseAdmin
      .from("projects")
      .select("id, customer_user_id")
      .eq("id", data.projectId)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!project || project.customer_user_id !== userId) {
      throw new Error("You can only change notification settings for your own project.");
    }

    const { error } = await supabaseAdmin
      .from("projects")
      .update({ notify_customer: data.notify })
      .eq("id", data.projectId);
    if (error) throw new Error(error.message);
    return { ok: true, notify: data.notify };
  });
