import { type DbClient } from "@/lib/db-client";
import { isFilledString } from "@/lib/checked";
type Admin = DbClient;

/** Head of the Construction team (department head, else a head-designation member). */
export async function constructionHead(admin: Admin) {
  const { data: dept } = await admin
    .from("departments")
    .select("id, head_id")
    .ilike("name", "construction")
    .maybeSingle();
  if (!dept) return { deptId: null as string | null, headId: null as string | null };
  if (dept.head_id) return { deptId: dept.id, headId: dept.head_id };
  const { data: p } = await admin
    .from("profiles")
    .select("id, designation_id")
    .eq("department_id", dept.id)
    .eq("is_active", true);
  const people = p ?? [];
  const ids = people.map((x) => x.designation_id).filter(isFilledString);
  let headIds = new Set<string>();
  if (ids.length) {
    const { data: d } = await admin.from("designations").select("id").in("id", ids).eq("is_head", true);
    headIds = new Set((d ?? []).map((x) => x.id));
  }
  const head = people.find((x) => x.designation_id && headIds.has(x.designation_id));
  const fallback = await admin.from("user_roles").select("user_id").eq("role", "team_head");
  const headId =
    head?.id ??
    people.find((x) => (fallback.data ?? []).some((r) => r.user_id === x.id))?.id ??
    null;
  return { deptId: dept.id, headId };
}

/**
 * When the customer approved the handover asking for an execution quotation and
 * that quotation's payment is confirmed, the project moves to the Construction head.
 */
export async function assignExecutionToConstruction(admin: Admin, projectId: string, projectName: string) {
  const { data: h } = await admin
    .from("project_handovers")
    .select("id")
    .eq("project_id", projectId)
    .eq("status", "approved_execution")
    .is("execution_assigned_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!h) return;

  const { deptId, headId } = await constructionHead(admin);
  const { data: before } = await admin
    .from("projects")
    .select("owner_id, department_id")
    .eq("id", projectId)
    .maybeSingle();

  if (deptId) {
    await admin
      .from("projects")
      .update({ department_id: deptId, ...(headId ? { owner_id: headId } : {}) })
      .eq("id", projectId);
    await admin.from("project_assignments").insert({
      project_id: projectId,
      from_owner_id: before?.owner_id ?? null,
      to_owner_id: headId,
      from_department_id: before?.department_id ?? null,
      to_department_id: deptId,
      note: "Execution payment confirmed — handed to Construction",
    });
  }
  await admin
    .from("project_handovers")
    .update({ execution_assigned_at: new Date().toISOString() })
    .eq("id", h.id);

  if (headId) {
    await admin.from("notifications").insert({
      user_id: headId,
      is_read: false,
      title: "New execution project assigned",
      body: `${projectName}: execution payment confirmed. Project ab aapki Construction team ke paas hai.`,
      link: `/projects/${projectId}`,
    });
  } else {
    await admin.rpc("notify_super_admins", {
      _title: "Construction head not set",
      _body: `${projectName}: execution payment confirmed, lekin Construction team ka head set nahi hai.`,
      _link: "/settings",
    });
  }
  await admin.from("project_updates").insert({
    project_id: projectId,
    event_type: "execution_assigned",
    title: "Project handed to Construction team",
    body: "Execution payment confirmed. Construction head ko assign kiya gaya.",
    email_sent: false,
    is_internal: true,
  });
}
