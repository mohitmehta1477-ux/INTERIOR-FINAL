import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type { ReconRow, ReconSummary } from "./reconciliation.server";

/**
 * Finance reconciliation: received vs outstanding across every project, with
 * refund / reversal inconsistencies flagged. Finance team and super admins only.
 */
export const getReconciliation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: roleRows } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    const roles = (roleRows ?? []).map((r: { role: string }) => r.role);
    const allowed =
      roles.includes("super_admin") ||
      roles.some((r) => r === "finance_head" || r === "finance_manager" || r === "finance_executive");
    if (!allowed) throw new Error("Only the finance team can open reconciliation.");

    const { buildReconciliation } = await import("./reconciliation.server");
    return buildReconciliation(supabaseAdmin);
  });
