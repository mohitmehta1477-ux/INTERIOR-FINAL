import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Runs the idle-lead alert sweep (yellow at 1 day, red + head alert at 2). */
export const runStaleLeadAlerts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { runStaleLeadScan } = await import("./stale-leads.server");
    return runStaleLeadScan();
  });
