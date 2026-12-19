import { createServerFn } from "@tanstack/react-start";

/**
 * Fixed demo accounts — one per role/team seat. Emails/passwords are hardcoded on
 * the server so the public sign-in page can only ever provision these exact logins.
 */
export const DEMO_PASSWORD = "Demo@2025!Secure#CRM";

export const DEMO_ACCOUNTS = [
  { key: "super_admin", role: "super_admin", label: "Super Admin", name: "Demo Super Admin" },
  { key: "sales_head", role: "sales_head", label: "Sales Head", name: "Demo Sales Head" },
  {
    key: "sales_executive",
    role: "sales_executive",
    label: "Sales Executive",
    name: "Demo Sales Executive",
  },
  {
    key: "designer_head",
    role: "team_head",
    label: "Designer Head",
    name: "Demo Designer Head",
    department: "Design",
    designation: "Designer Head",
  },
  {
    key: "designer",
    role: "team_head",
    label: "Designer",
    name: "Demo Designer",
    department: "Design",
    designation: "Designer",
  },
  {
    key: "draftsman",
    role: "team_member",
    label: "3D Draftsman",
    name: "Demo 3D Draftsman",
    department: "Design",
    designation: "3D Draftsman",
  },
  {
    key: "construction_head",
    role: "team_head",
    label: "Construction Head",
    name: "Demo Construction Head",
    department: "Construction / Renovation",
    designation: "Construction Head",
  },
  {
    key: "project_manager",
    role: "team_head",
    label: "Project Manager",
    name: "Demo Project Manager",
    department: "Construction / Renovation",
    designation: "Project Manager",
  },
  {
    key: "project_executive",
    role: "team_member",
    label: "Project Executive",
    name: "Demo Project Executive",
    department: "Construction / Renovation",
    designation: "Project Executive",
  },
  { key: "finance_head", role: "finance_head", label: "Finance Head", name: "Demo Finance Head" },
  {
    key: "finance_manager",
    role: "finance_manager",
    label: "Finance Manager",
    name: "Demo Finance Manager",
  },
  {
    key: "finance_executive",
    role: "finance_executive",
    label: "Finance Executive",
    name: "Demo Finance Executive",
  },
  {
    key: "hr_head",
    role: "hr_head",
    label: "HR Head",
    name: "Demo HR Head",
    department: "HR",
    designation: "HR Head",
  },
  {
    key: "hr_executive",
    role: "hr_executive",
    label: "HR Executive",
    name: "Demo HR Executive",
    department: "HR",
    designation: "HR Executive",
  },
  { key: "customer", role: "customer", label: "Customer", name: "Demo Customer" },
] as const;

export type DemoKey = (typeof DEMO_ACCOUNTS)[number]["key"];

export const demoEmail = (key: string) => `demo.${key.replace(/_/g, "-")}@demo.interiorhomeexpert.app`;

/** Which demo seat reports to which head. */
const DEMO_MANAGER: Record<string, string> = {
  sales_executive: "sales_head",
  designer: "designer_head",
  draftsman: "designer_head",
  project_manager: "construction_head",
  project_executive: "construction_head",
  finance_manager: "finance_head",
  finance_executive: "finance_head",
  hr_executive: "hr_head",
};

/**
 * Idempotently provisions demo logins and returns their credentials.
 * Pass a key to provision only that seat (fast path for the sign-in buttons).
 * Only the fixed list above can be created — no caller-supplied credentials.
 */
export const ensureDemoAccounts = createServerFn({ method: "GET" })
  .inputValidator((data: { key?: string } | undefined) => ({
    key:
      data?.key && DEMO_ACCOUNTS.some((a) => a.key === data.key) ? (data.key) : undefined,
  }))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin;
    const failures: string[] = [];

    const wanted = data.key
      ? DEMO_ACCOUNTS.filter(
          (a) => a.key === data.key || a.key === DEMO_MANAGER[data.key ?? ""],
        )
      : DEMO_ACCOUNTS;

    const { data: list, error: listError } = await supabaseAdmin.auth.admin.listUsers({
      page: 1,
      perPage: 200,
    });
    if (listError) throw new Error(`Demo setup failed while reading users: ${listError.message}`);
    const existing = new Map((list?.users ?? []).map((u) => [u.email ?? "", u.id]));

    const { data: departments } = await admin.from("departments").select("id, name");
    const { data: designations } = await admin
      .from("designations")
      .select("id, title, department_id");
    const deptByName = new Map<string, string>(
      (departments ?? []).map((d: { id: string; name: string }) => [d.name, d.id]),
    );
    const desigByKey = new Map<string, string>(
      (designations ?? []).map((d: { id: string; title: string; department_id: string | null }) => [
        `${d.department_id}|${d.title}`,
        d.id,
      ]),
    );

    const idByKey = new Map<string, string>();

    for (const account of wanted) {
      const email = demoEmail(account.key);
      let userId = existing.get(email);

      if (userId) {
        const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, {
          password: DEMO_PASSWORD,
          email_confirm: true,
        });
        if (error) failures.push(`${account.label}: ${error.message}`);
      } else {
        const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
          email,
          password: DEMO_PASSWORD,
          email_confirm: true,
          user_metadata: { full_name: account.name },
        });
        if (error || !created?.user) {
          failures.push(`${account.label}: ${error?.message ?? "account could not be created"}`);
          continue;
        }
        userId = created.user.id;
      }
      idByKey.set(account.key, userId);

      const departmentName = "department" in account ? account.department : null;
      const designationTitle = "designation" in account ? account.designation : null;
      const departmentId = departmentName ? (deptByName.get(departmentName) ?? null) : null;
      const designationId =
        departmentId && designationTitle
          ? (desigByKey.get(`${departmentId}|${designationTitle}`) ?? null)
          : null;

      const managerKey = DEMO_MANAGER[account.key];
      const managerId = managerKey
        ? (idByKey.get(managerKey) ?? existing.get(demoEmail(managerKey)) ?? null)
        : null;

      // Profile row is created by the signup trigger; make sure it exists either way.
      const { error: upsertError } = await admin.from("profiles").upsert(
        {
          id: userId,
          full_name: account.name,
          email,
          is_active: true,
          ...(managerId ? { manager_id: managerId } : {}),
          ...(departmentId ? { department_id: departmentId } : {}),
          ...(designationId
            ? { designation_id: designationId, designation: designationTitle }
            : {}),
        },
        { onConflict: "id" },
      );
      if (upsertError) failures.push(`${account.label} profile: ${upsertError.message}`);

      const { data: currentRoles } = await admin
        .from("user_roles")
        .select("role")
        .eq("user_id", userId);
      const hasRole = (currentRoles ?? []).some((r: { role: string }) => r.role === account.role);
      if (!hasRole) {
        await admin.from("user_roles").delete().eq("user_id", userId);
        const { error: roleError } = await admin
          .from("user_roles")
          .insert({ user_id: userId, role: account.role });
        if (roleError) failures.push(`${account.label} role: ${roleError.message}`);
      }
    }

    if (failures.length >= wanted.length) {
      throw new Error(`Demo accounts could not be prepared. ${failures[0]}`);
    }


  return {
    password: DEMO_PASSWORD,
    warnings: failures,
    accounts: DEMO_ACCOUNTS.map((a) => ({
      key: a.key,
      role: a.role,
      label: a.label,
      email: demoEmail(a.key),
    })),
  };
});
