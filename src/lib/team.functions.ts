import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { untypedDb } from "@/lib/db-client";

const reassignSchema = z.object({
  userId: z.string().uuid(),
  /** `null` hands the member back to the automatic reporting rule. */
  managerId: z.string().uuid().nullable(),
});

/**
 * Head-scoped manager reassignment. The database decides the scope
 * (`can_reassign_manager`), so a head can never touch another team,
 * a super admin, or themselves — even if the UI is tampered with.
 */
export const reassignTeamManager = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => reassignSchema.parse(data))
  .handler(async ({ data, context }) => {
    // Both database functions accept "no manager" (null), which the generated types leave out.
    const db = untypedDb(context.supabase);
    const { data: allowed, error: checkError } = await db.rpc("can_reassign_manager", {
      _actor: context.userId,
      _target: data.userId,
      _new_manager: data.managerId,
    });
    if (checkError) throw new Error(checkError.message);
    if (allowed !== true) {
      throw new Error(
        "Out of scope — you can only reassign managers inside your own team.",
      );
    }

    const { error } = await db.rpc("reassign_team_manager", {
      _target: data.userId,
      _new_manager: data.managerId,
    });
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });
