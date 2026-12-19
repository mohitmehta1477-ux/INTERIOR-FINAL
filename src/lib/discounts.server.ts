/**
 * Discount approval rules (server-only).
 *
 * A revision may carry a discount, but how much depends on who you are:
 *  - executive / team member: up to EXECUTIVE_MAX_DISCOUNT_PERCENT (5%)
 *  - team head: up to HEAD_MAX_DISCOUNT_PERCENT (10%)
 *  - super admin: up to MAX_DISCOUNT_PERCENT
 *
 * An executive who needs more raises an approval request; once the head
 * approves it, that lead's next quotation may use the approved percent.
 */

import {
  EXECUTIVE_MAX_DISCOUNT_PERCENT,
  HEAD_MAX_DISCOUNT_PERCENT,
  MAX_DISCOUNT_PERCENT,
} from "@/lib/crm/types";

import { callerDepartmentId, departmentHeadId, isSuperAdmin } from "./handover.server";
import { firstOf, recordOf, toNumber } from "@/lib/checked";
import { type DbClient } from "@/lib/db-client";

type Sb = DbClient;

const HEAD_ROLES = ["sales_head", "team_head", "finance_head", "hr_head"] as const;

export type DiscountTier = "super_admin" | "head" | "member";

/** True when the user leads a team (role, appointed head, or head designation). */
export async function isTeamHead(supabase: Sb, userId: string) {
  for (const role of HEAD_ROLES) {
    const { data } = await supabase.rpc("has_role", { _user_id: userId, _role: role });
    if (data === true) return true;
  }
  const { data: dept } = await supabase
    .from("departments")
    .select("id")
    .eq("head_id", userId)
    .limit(1)
    .maybeSingle();
  if (dept?.id) return true;

  const { data: profile } = await supabase
    .from("profiles")
    .select("designation_id")
    .eq("id", userId)
    .maybeSingle();
  if (!profile?.designation_id) return false;
  const { data: designation } = await supabase
    .from("designations")
    .select("is_head")
    .eq("id", profile.designation_id)
    .maybeSingle();
  return designation?.is_head === true;
}

/** The discount ceiling this user may apply without asking anyone. */
export async function discountTier(
  supabase: Sb,
  userId: string,
): Promise<{ tier: DiscountTier; ownCap: number }> {
  if (await isSuperAdmin(supabase, userId)) {
    return { tier: "super_admin", ownCap: MAX_DISCOUNT_PERCENT };
  }
  if (await isTeamHead(supabase, userId)) {
    return { tier: "head", ownCap: HEAD_MAX_DISCOUNT_PERCENT };
  }
  return { tier: "member", ownCap: EXECUTIVE_MAX_DISCOUNT_PERCENT };
}

/** The head who should decide this user's discount requests. */
export async function approverFor(supabase: Sb, userId: string) {
  const { data: profile } = await supabase
    .from("profiles")
    .select("manager_id, department_id")
    .eq("id", userId)
    .maybeSingle();
  if (profile?.manager_id) return profile.manager_id;
  const deptId = profile?.department_id ?? (await callerDepartmentId(supabase, userId));
  if (!deptId) return null;
  const head = await departmentHeadId(supabase, deptId);
  if (head && head !== userId) return head;

  // Fallback: a teammate in the same department holding a head designation or head role.
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: mates } = await supabaseAdmin
    .from("profiles")
    .select("id, is_active, designations:designation_id(is_head)")
    .eq("department_id", deptId)
    .neq("id", userId);
  const active = (mates ?? []).filter((m) => m.is_active !== false);
  const byDesignation = active.find((m) => Boolean(recordOf(firstOf(m.designations))["is_head"]));
  if (byDesignation) return byDesignation.id;
  if (active.length) {
    const { data: roles } = await supabaseAdmin
      .from("user_roles")
      .select("user_id, role")
      .in("user_id", active.map((m) => m.id))
      .in("role", [...HEAD_ROLES]);
    if (roles?.[0]) return roles[0].user_id;
  }
  return null;
}

/** An approved, unused grant for this lead that covers `percent`. */
export async function findApprovedGrant(
  supabase: Sb,
  userId: string,
  leadId: string,
  percent: number,
) {
  const { data } = await supabase
    .from("discount_approvals")
    .select("id, requested_percent")
    .eq("lead_id", leadId)
    .eq("requested_by", userId)
    .eq("status", "approved")
    .eq("kind", "discount")
    .is("used_at", null)
    .order("requested_percent", { ascending: false });
  const rows = data ?? [];
  return rows.find((r) => toNumber(r.requested_percent) + 0.0001 >= percent) ?? null;
}

/** The highest discount this user may apply on this lead right now. */
export async function discountAllowance(supabase: Sb, userId: string, leadId: string) {
  const { tier, ownCap } = await discountTier(supabase, userId);
  const grant =
    tier === "super_admin" ? null : await findApprovedGrant(supabase, userId, leadId, 0);
  const approvedPercent = grant ? toNumber(grant.requested_percent) : 0;
  const ceiling = tier === "head" ? MAX_DISCOUNT_PERCENT : HEAD_MAX_DISCOUNT_PERCENT;
  return {
    tier,
    ownCap,
    /** Percent unlocked by an approved request (0 when none). */
    approvedPercent,
    /** What the person can actually enter today. */
    maxPercent: Math.min(Math.max(ownCap, approvedPercent), MAX_DISCOUNT_PERCENT),
    /** Highest percent they may ask their head for. */
    requestableUpTo: tier === "super_admin" ? ownCap : ceiling,
  };
}

/** Enforces the cap when a quotation is created, and consumes any grant used. */
export async function assertDiscountAllowed(
  supabase: Sb,
  userId: string,
  leadId: string,
  percent: number,
) {
  if (percent <= 0) return;
  const allowance = await discountAllowance(supabase, userId, leadId);
  if (percent > allowance.maxPercent + 0.0001) {
    throw new Error(
      allowance.tier === "member"
        ? `Aap max ${allowance.ownCap}% discount de sakte hain. ${percent}% ke liye apne head se approval lein.`
        : `Aap max ${allowance.maxPercent}% discount de sakte hain.`,
    );
  }
  if (percent > allowance.ownCap + 0.0001) {
    const grant = await findApprovedGrant(supabase, userId, leadId, percent);
    if (grant) {
      await supabase
        .from("discount_approvals")
        .update({ used_at: new Date().toISOString() })
        .eq("id", grant.id);
    }
  }
}
