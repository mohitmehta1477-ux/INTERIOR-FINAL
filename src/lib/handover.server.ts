import { firstOf, recordOf, toText } from "@/lib/checked";
import { type DbClient } from "@/lib/db-client";
/**
 * Handover rules (server-only).
 *
 * A head can only forward a project to the HEAD of another team. That head
 * then assigns it onward inside his own team. Inside your own team you may
 * hand it to any active member. Super admins are not restricted.
 */

type Sb = DbClient;

export const CROSS_TEAM_ONLY_HEAD =
  "Doosri team me project sirf us team ke head ko bheja ja sakta hai.";

export async function isSuperAdmin(supabase: Sb, userId: string) {
  const { data } = await supabase.rpc("has_role", {
    _user_id: userId,
    _role: "super_admin",
  });
  return data === true;
}

/** The department a user belongs to. */
export async function callerDepartmentId(supabase: Sb, userId: string) {
  const { data } = await supabase
    .from("profiles")
    .select("department_id")
    .eq("id", userId)
    .maybeSingle();
  return data?.department_id ?? null;
}

/**
 * The head of a department: `departments.head_id` first, otherwise the active
 * member holding an `is_head` designation in that department.
 */
export async function departmentHeadId(supabase: Sb, departmentId: string) {
  const { data: dept } = await supabase
    .from("departments")
    .select("head_id")
    .eq("id", departmentId)
    .maybeSingle();
  if (dept?.head_id) return dept.head_id;

  const { data: designations } = await supabase
    .from("designations")
    .select("id")
    .eq("department_id", departmentId)
    .eq("is_head", true);
  const ids = (designations ?? []).map((d: { id: string }) => d.id);
  if (ids.length === 0) return null;

  const { data: head } = await supabase
    .from("profiles")
    .select("id")
    .eq("department_id", departmentId)
    .eq("is_active", true)
    .in("designation_id", ids)
    .limit(1)
    .maybeSingle();
  return head?.id ?? null;
}

/** Active members of a department. */
export async function departmentMembers(supabase: Sb, departmentId: string) {
  const { data } = await supabase
    .from("profiles")
    .select("id, full_name, email, department_id")
    .eq("department_id", departmentId)
    .eq("is_active", true)
    .order("full_name", { ascending: true });
  return (data ?? []) as {
    id: string;
    full_name: string | null;
    email: string | null;
    department_id: string | null;
  }[];
}

/** Throws a readable error when the target person is not a legal handover target. */
export async function assertHandoverTarget(
  supabase: Sb,
  userId: string,
  departmentId: string | null,
  ownerId: string | null,
) {
  if (await isSuperAdmin(supabase, userId)) return;
  if (!ownerId || !departmentId) return;

  const myDept = await callerDepartmentId(supabase, userId);

  if (myDept && departmentId === myDept) {
    const members = await departmentMembers(supabase, departmentId);
    if (!members.some((m) => m.id === ownerId)) {
      throw new Error("Ye person is team ka active member nahi hai.");
    }
    return;
  }

  const headId = await departmentHeadId(supabase, departmentId);
  if (!headId || headId !== ownerId) throw new Error(CROSS_TEAM_ONLY_HEAD);
}

/** Allowed teams + people for the signed-in user's handover dropdowns. */
export async function handoverTargets(supabase: Sb, userId: string) {
  const superAdmin = await isSuperAdmin(supabase, userId);
  const myDept = await callerDepartmentId(supabase, userId);

  const { data: departments } = await supabase
    .from("departments")
    .select("id, name")
    .order("name", { ascending: true });

  const out: {
    id: string;
    name: string;
    isOwnTeam: boolean;
    people: { id: string; name: string; isHead: boolean }[];
  }[] = [];

  for (const dept of departments ?? []) {
    const isOwnTeam = Boolean(myDept) && dept.id === myDept;
    if (superAdmin || isOwnTeam) {
      const members = await departmentMembers(supabase, dept.id);
      const headId = await departmentHeadId(supabase, dept.id);
      out.push({
        id: dept.id,
        name: dept.name,
        isOwnTeam,
        people: members.map((m) => ({
          id: m.id,
          name: m.full_name || m.email || "Unnamed",
          isHead: m.id === headId,
        })),
      });
      continue;
    }

    const headId = await departmentHeadId(supabase, dept.id);
    if (!headId) continue;
    const { data: head } = await supabase
      .from("profiles")
      .select("id, full_name, email")
      .eq("id", headId)
      .maybeSingle();
    out.push({
      id: dept.id,
      name: dept.name,
      isOwnTeam: false,
      people: head
        ? [{ id: head.id, name: head.full_name || head.email || "Team head", isHead: true }]
        : [],
    });
  }

  return { superAdmin, ownDepartmentId: myDept, departments: out };
}

/** Execution handovers never cross departments and only target Site Engineers. */
export async function executionTargets(supabase: Sb, userId: string, projectId: string) {
  const { data: allowed } = await supabase.rpc("is_construction_head", { _user: userId, _project: projectId });
  if (!allowed) return { superAdmin: false, ownDepartmentId: null, departments: [] };
  const { data: project } = await supabase.from("projects").select("department_id").eq("id", projectId).single();
  if (!project?.department_id) throw new Error("This project has no team yet.");
  const { data: dept } = await supabase.from("departments").select("id, name").eq("id", project.department_id).single();
  if (!dept) throw new Error("This project's team was not found.");
  const { data: members, error } = await supabase.from("profiles").select("id, full_name, designation, designations(title)").eq("department_id", dept.id).eq("is_active", true);
  if (error) throw new Error(error.message);
  const people = (members ?? []).filter((m) => toText(recordOf(firstOf(m.designations))["title"] ?? m.designation ?? "").trim().toLowerCase() === "site engineer").map((m) => ({ id: m.id, name: m.full_name || "Site Engineer", isHead: false }));
  return { superAdmin: false, ownDepartmentId: dept.id, departments: [{ id: dept.id, name: dept.name, isOwnTeam: true, people }] };
}

/** Only super admins and team heads may hand a project onward. */
export async function canHandover(supabase: Sb, userId: string) {
  if (await isSuperAdmin(supabase, userId)) return true;
  const { data: headed } = await supabase
    .from("departments")
    .select("id")
    .eq("head_id", userId)
    .limit(1);
  if ((headed ?? []).length) return true;
  const { data: me } = await supabase
    .from("profiles")
    .select("designation_id")
    .eq("id", userId)
    .maybeSingle();
  if (me?.designation_id) {
    const { data: d } = await supabase
      .from("designations")
      .select("is_head")
      .eq("id", me.designation_id)
      .maybeSingle();
    if (d?.is_head) return true;
  }
  const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", userId);
  return (roles ?? []).some((r: { role: string }) => toText(r.role).endsWith("_head"));
}
