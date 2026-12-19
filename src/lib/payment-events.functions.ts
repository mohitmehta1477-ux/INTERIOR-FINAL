import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const listSchema = z.object({
  projectId: z.string().uuid().optional(),
  paymentRequestId: z.string().uuid().optional(),
});

export interface PaymentEventRow {
  id: string;
  payment_request_id: string | null;
  project_id: string | null;
  action: string;
  note: string | null;
  amount: number | null;
  actor_name: string | null;
  actor_email: string | null;
  actor_side: string;
  created_at: string;
}

/**
 * The payment audit trail — raised, emailed, opened, proof submitted,
 * confirmed. RLS keeps it to the project's people, finance and super admins.
 */
export const listPaymentEvents = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => listSchema.parse(input))
  .handler(async ({ data, context }) => {
    let query = context.supabase
      .from("payment_events")
      .select(
        "id, payment_request_id, project_id, action, note, amount, actor_name, actor_email, actor_side, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(300);

    if (data.projectId) query = query.eq("project_id", data.projectId);
    if (data.paymentRequestId) query = query.eq("payment_request_id", data.paymentRequestId);

    const { data: rows, error } = await query;
    if (error) throw new Error(error.message);
    return (rows ?? []);
  });
