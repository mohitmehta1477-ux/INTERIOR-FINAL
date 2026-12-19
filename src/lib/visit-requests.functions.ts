import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isFilledString } from "@/lib/checked";

type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];

/** The project's team head (department head), falling back to null. */
async function projectHead(admin: Admin, projectId: string) {
  const { data: p } = await admin
    .from("projects")
    .select("id, name, department_id, owner_id")
    .eq("id", projectId)
    .maybeSingle();
  if (!p) throw new Error("Project not found");
  let headId: string | null = null;
  if (p.department_id) {
    const { data: d } = await admin
      .from("departments")
      .select("head_id")
      .eq("id", p.department_id)
      .maybeSingle();
    headId = d?.head_id ?? null;
  }
  return { project: p, headId };
}

async function isSuperAdmin(admin: Admin, userId: string) {
  const { data } = await admin.rpc("has_role", { _user_id: userId, _role: "super_admin" });
  return !!data;
}

export const listVisitRequests = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ projectId: z.string().uuid() }).parse(i))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { headId } = await projectHead(supabaseAdmin, data.projectId);
    const isHead = headId === context.userId || (await isSuperAdmin(supabaseAdmin, context.userId));
    const { data: rows } = await context.supabase
      .from("site_visit_requests")
      .select("*")
      .eq("project_id", data.projectId)
      .order("created_at", { ascending: false });
    const ids = [...new Set((rows ?? []).flatMap((r) => [r.requested_by, r.decided_by].filter(isFilledString)))];
    const { data: profs } = ids.length
      ? await supabaseAdmin.from("profiles").select("id, full_name").in("id", ids)
      : { data: [] };
    const names = new Map((profs ?? []).map((p) => [p.id, p.full_name]));
    return {
      isHead,
      items: (rows ?? []).map((r) => ({
        ...r,
        requester: names.get(r.requested_by) ?? "Team",
        decider: r.decided_by ? names.get(r.decided_by) ?? "Head" : null,
      })),
    };
  });

export const requestSiteVisit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z
      .object({
        projectId: z.string().uuid(),
        visitDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        purpose: z.string().trim().min(3).max(1000),
      })
      .parse(i),
  )
  .handler(async ({ data, context }) => {
    const { data: allowed } = await context.supabase.rpc("can_manage_project", {
      _user: context.userId,
      _project: data.projectId,
    });
    if (!allowed) throw new Error("You can't request a visit on this project.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { project, headId } = await projectHead(supabaseAdmin, data.projectId);
    if (headId === context.userId) throw new Error("Team head site visit request nahi bhejta — sirf approve/reject karta hai.");
    const { error } = await supabaseAdmin.from("site_visit_requests").insert({
      project_id: data.projectId,
      requested_by: context.userId,
      visit_date: data.visitDate,
      purpose: data.purpose,
      approver_id: headId,
    });
    if (error) throw new Error(error.message);
    const link = `/projects/${data.projectId}`;
    if (headId) {
      await supabaseAdmin.from("notifications").insert({
        user_id: headId,
        title: "Site visit approval needed",
        body: `${project.name} — visit on ${data.visitDate}: ${data.purpose}`,
        link,
        is_read: false,
      });
    } else {
      await supabaseAdmin.rpc("notify_super_admins", {
        _title: "Site visit approval needed",
        _body: `${project.name} — visit on ${data.visitDate}`,
        _link: link,
      });
    }
    return { ok: true };
  });

export const decideSiteVisit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        approve: z.boolean(),
        note: z.string().max(500).optional(),
      })
      .parse(i),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: req } = await supabaseAdmin
      .from("site_visit_requests")
      .select("*")
      .eq("id", data.id)
      .maybeSingle();
    if (!req) throw new Error("Request not found");
    if (req.status !== "pending") throw new Error("Already decided");
    const { project, headId } = await projectHead(supabaseAdmin, req.project_id);
    const ok = headId === context.userId || (await isSuperAdmin(supabaseAdmin, context.userId));
    if (!ok) throw new Error("Only the team head can decide site visits.");
    await supabaseAdmin
      .from("site_visit_requests")
      .update({
        status: data.approve ? "approved" : "rejected",
        decided_by: context.userId,
        decided_at: new Date().toISOString(),
        decision_note: data.note ?? null,
      })
      .eq("id", data.id);
    let deciderName = "Team head";
    {
      const { data: dp } = await supabaseAdmin
        .from("profiles")
        .select("full_name")
        .eq("id", context.userId)
        .maybeSingle();
      if (dp?.full_name) deciderName = dp.full_name;
    }
    await supabaseAdmin.from("notifications").insert({
      user_id: req.requested_by,
      title: data.approve ? "Site visit approved" : "Site visit rejected",
      body: `${project.name} — ${req.visit_date} · by ${deciderName}${data.note ? `: ${data.note}` : ""}`,
      link: `/projects/${req.project_id}`,
      is_read: false,
    });
    return { ok: true };
  });
