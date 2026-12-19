import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { employeeContactSchema } from "@/lib/crm/employee-contact";
import { type DbClient } from "@/lib/db-client";
import { type Database } from "@/integrations/supabase/types";

const createSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  fullName: z.string().min(1),
  departmentId: z.string().uuid().nullable().optional(),
  designationId: z.string().uuid().nullable().optional(),
  employeeCode: z.string().nullable().optional(),
}).merge(employeeContactSchema);

const assignSchema = z.object({
  userId: z.string().uuid(),
  departmentId: z.string().uuid().nullable().optional(),
  designationId: z.string().uuid().nullable().optional(),
});

const userIdSchema = z.object({ userId: z.string().uuid() });

const passwordSchema = z.object({
  userId: z.string().uuid(),
  password: z.string().min(6),
});

type AppRole = Database["public"]["Enums"]["app_role"];

type AdminCtx = { supabase: DbClient; userId: string };

async function isSuperAdmin(context: AdminCtx) {
  const { data } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "super_admin",
  });
  return data === true;
}

/**
 * Who may the signed-in user manage?
 * Employee logins are an HR job: super admin and the HR desk manage everyone,
 * nobody else can create, edit or delete an employee account.
 * `null` = full scope.
 */
async function resolveManageScope(context: AdminCtx): Promise<string | null> {
  if (await isSuperAdmin(context)) return null;

  for (const role of ["hr_head", "hr_executive"] as const) {
    const { data } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: role,
    });
    if (data === true) return null;
  }

  throw new Error("Only HR (or the super admin) can manage employee accounts.");
}

/** A head may only touch people inside their own team (and never a super admin). */
async function assertTargetInScope(
  admin: DbClient,
  scope: string | null,
  context: AdminCtx,
  targetUserId: string,
) {
  if (scope === null) return;
  const { data: target } = await admin
    .from("profiles")
    .select("department_id, manager_id")
    .eq("id", targetUserId)
    .maybeSingle();
  if (!target) throw new Error("Employee not found.");

  const inTeam =
    target.department_id === scope || target.manager_id === context.userId;
  if (!inTeam) throw new Error("You can only manage employees in your own team.");

  const { data: roles } = await admin
    .from("user_roles")
    .select("role")
    .eq("user_id", targetUserId);
  if ((roles ?? []).some((r: { role: string }) => r.role === "super_admin")) {
    throw new Error("You cannot manage a super admin account.");
  }
}

/** Heads can only use designations that belong to their own team. */
async function assertDesignationInScope(
  admin: DbClient,
  scope: string | null,
  designationId: string | null,
) {
  if (scope === null || !designationId) return;
  const { data: desig } = await admin
    .from("designations")
    .select("department_id, default_role")
    .eq("id", designationId)
    .maybeSingle();
  if (!desig) throw new Error("Designation not found.");
  if (desig.department_id && desig.department_id !== scope) {
    throw new Error("That designation belongs to another team.");
  }
  if (desig.default_role === "super_admin") {
    throw new Error("You cannot assign the super admin role.");
  }
}

/**
 * Places a user on a Team + Designation.
 * The database derives the reporting head; the designation decides the access role.
 */
async function applyPosition(
  admin: DbClient,
  userId: string,
  departmentId: string | null,
  designationId: string | null,
) {
  let role: AppRole = "sales_executive";
  let departmentFromDesignation: string | null = null;

  if (designationId) {
    const { data: desig, error } = await admin
      .from("designations")
      .select("id, default_role, department_id")
      .eq("id", designationId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!desig) throw new Error("Designation not found.");
    role = desig.default_role ?? "sales_executive";
    departmentFromDesignation = desig.department_id ?? null;
  }

  const { error: profileError } = await admin
    .from("profiles")
    .update({
      department_id: departmentId ?? departmentFromDesignation,
      designation_id: designationId,
    })
    .eq("id", userId);
  if (profileError) throw new Error(profileError.message);

  await admin.from("user_roles").delete().eq("user_id", userId);
  const { error: roleError } = await admin
    .from("user_roles")
    .insert({ user_id: userId, role });
  if (roleError) throw new Error(roleError.message);
}

/** Super admin creates a login for an employee (Team + Designation only). */
export const createEmployeeAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => createSchema.parse(input))
  .handler(async ({ data, context }) => {
    const scope = await resolveManageScope(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin;
    // A head always creates inside their own team.
    const departmentId = scope ?? data.departmentId ?? null;
    await assertDesignationInScope(admin, scope, data.designationId ?? null);

    const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
      user_metadata: { full_name: data.fullName },
    });
    if (error || !created.user) throw new Error(error?.message ?? "Could not create user");

    const userId = created.user.id;

    const { error: contactError } = await admin
      .from("employee_personal_contacts")
      .insert({ user_id: userId, personal_phone: data.personalPhone });
    if (contactError) {
      await supabaseAdmin.auth.admin.deleteUser(userId);
      throw new Error("Could not save employee contact details. Please try again.");
    }

    const { error: profileError } = await admin
      .from("profiles")
      .update({
        full_name: data.fullName,
        employee_code: data.employeeCode ?? null,
        phone: data.phone ?? null,
        is_active: true,
      })
      .eq("id", userId);
    if (profileError) throw new Error(profileError.message);

    await applyPosition(admin, userId, departmentId, data.designationId ?? null);

    const { notifyStaff } = await import("./notify.server");
    await notifyStaff({
      to: data.email,
      title: "Your CRM account is ready",
      lines: [
        `Hello ${data.fullName}, an account has been created for you.`,
        `Email: ${data.email}`,
        `Temporary password: ${data.password}`,
        "Please sign in and change your password.",
      ],
    });

    return { userId };
  });

/** Super admin moves an employee to another team/designation. */
export const assignEmployeePosition = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => assignSchema.parse(input))
  .handler(async ({ data, context }) => {
    const scope = await resolveManageScope(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin;
    await assertTargetInScope(admin, scope, context, data.userId);
    await assertDesignationInScope(admin, scope, data.designationId ?? null);
    await applyPosition(
      admin,
      data.userId,
      scope ?? data.departmentId ?? null,
      data.designationId ?? null,
    );
    const { notifyStaff } = await import("./notify.server");
    const { data: profile } = await (
      supabaseAdmin
    )
      .from("profiles")
      .select("email, full_name")
      .eq("id", data.userId)
      .maybeSingle();
    if (profile?.email) {
      await notifyStaff({
        to: profile.email,
        title: "Your team / designation was updated",
        lines: [
          `Hello ${profile.full_name ?? "there"}, your position in the CRM was updated by the admin.`,
          "Sign in to see your new access.",
        ],
      });
    }
    return { ok: true };
  });



/** Super admin permanently removes an employee login. */
export const deleteEmployeeAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => userIdSchema.parse(input))
  .handler(async ({ data, context }) => {
    const scope = await resolveManageScope(context);
    if (data.userId === (context as { userId: string }).userId) {
      throw new Error("You cannot delete your own account.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await assertTargetInScope(
      supabaseAdmin,
      scope,
      context,
      data.userId,
    );
    const { data: profile } = await (
      supabaseAdmin
    )
      .from("profiles")
      .select("email, full_name")
      .eq("id", data.userId)
      .maybeSingle();
    const { error } = await supabaseAdmin.auth.admin.deleteUser(data.userId);
    if (error) throw new Error(error.message);

    if (profile?.email) {
      const { notifyStaff } = await import("./notify.server");
      await notifyStaff({
        to: profile.email,
        title: "Your CRM access has been removed",
        lines: [
          `Hello ${profile.full_name ?? "there"}, your CRM account has been closed by the admin.`,
        ],
      });
    }
    return { ok: true };
  });

/** Super admin resets an employee password. */
export const setEmployeePassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => passwordSchema.parse(input))
  .handler(async ({ data, context }) => {
    const scope = await resolveManageScope(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await assertTargetInScope(
      supabaseAdmin,
      scope,
      context,
      data.userId,
    );
    const { error } = await supabaseAdmin.auth.admin.updateUserById(data.userId, {
      password: data.password,
    });
    if (error) throw new Error(error.message);

    const { notifyStaff } = await import("./notify.server");
    const { data: profile } = await (
      supabaseAdmin
    )
      .from("profiles")
      .select("email, full_name")
      .eq("id", data.userId)
      .maybeSingle();
    if (profile?.email) {
      await notifyStaff({
        to: profile.email,
        title: "Your CRM password was reset",
        lines: [
          `Hello ${profile.full_name ?? "there"}, an admin reset your password.`,
          `New password: ${data.password}`,
          "Please sign in and change it.",
        ],
      });
    }
    return { ok: true };
  });
