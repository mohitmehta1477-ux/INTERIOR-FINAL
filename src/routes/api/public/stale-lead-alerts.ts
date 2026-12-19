import { createFileRoute } from "@tanstack/react-router";

import { authenticateCronRequest } from "@/integrations/supabase/cron-auth";

/** Scheduled sweep: alerts executives (1 day idle) and heads (2 days idle). */
export const Route = createFileRoute("/api/public/stale-lead-alerts")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const denied = await authenticateCronRequest(request);
        if (denied) return denied;
        const { runStaleLeadScan } = await import("@/lib/stale-leads.server");
        const { runQuotationReminderScan } = await import(
          "@/lib/quotation-reminders.server"
        );
        const result = await runStaleLeadScan();
        const quotations = await runQuotationReminderScan();
        return Response.json({ ...result, quotations });
      },
    },
  },
});
