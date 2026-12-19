import { type DbClient } from "@/lib/db-client";
import { isFilledString, isOneOf } from "@/lib/checked";
import { Constants } from "@/integrations/supabase/types";
type AdminClient = DbClient;

export async function emailsForUserIds(
  admin: AdminClient,
  userIds: Array<string | null | undefined>,
): Promise<string[]> {
  const ids = [...new Set(userIds.filter((id): id is string => Boolean(id)))];
  if (!ids.length) return [];
  const { data } = await admin.from("profiles").select("email").in("id", ids);
  return [...new Set((data ?? []).map((row) => row.email).filter(isFilledString))];
}

export async function emailsForRoles(
  admin: AdminClient,
  roles: string[],
): Promise<string[]> {
  if (!roles.length) return [];
  const known = roles.filter((role) => isOneOf(Constants.public.Enums.app_role, role));
  if (!known.length) return [];
  const { data } = await admin.from("user_roles").select("user_id").in("role", known);
  return emailsForUserIds(
    admin,
    (data ?? []).map((row) => row.user_id),
  );
}

export async function emailsForDepartmentHeads(
  admin: AdminClient,
  departmentIds: Array<string | null | undefined>,
): Promise<string[]> {
  const ids = [...new Set(departmentIds.filter((id): id is string => Boolean(id)))];
  if (!ids.length) return [];
  const { data } = await admin.from("departments").select("head_id").in("id", ids);
  return emailsForUserIds(
    admin,
    (data ?? []).map((row: { head_id?: string | null }) => row.head_id),
  );
}

export async function emailsForProjectTeam(
  admin: AdminClient,
  projectId: string,
): Promise<string[]> {
  const [{ data: project }, { data: members }] = await Promise.all([
    admin
      .from("projects")
      .select("owner_id, department_id")
      .eq("id", projectId)
      .maybeSingle(),
    admin.from("project_members").select("user_id").eq("project_id", projectId),
  ]);
  const [people, heads, admins] = await Promise.all([
    emailsForUserIds(admin, [
      project?.owner_id,
      ...(members ?? []).map((row: { user_id: string }) => row.user_id),
    ]),
    emailsForDepartmentHeads(admin, [project?.department_id]),
    emailsForRoles(admin, ["super_admin"]),
  ]);
  return [...new Set([...people, ...heads, ...admins])];
}