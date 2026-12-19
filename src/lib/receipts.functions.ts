import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const byIdSchema = z.object({ requestId: z.string().uuid() });
const byTokenSchema = z.object({ token: z.string().min(10) });

/**
 * Staff receipt: RLS on payment_requests decides who may read the payment, and
 * the receipt is only built once that read succeeds.
 */
export const getReceipt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => byIdSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: allowed, error } = await context.supabase
      .from("payment_requests")
      .select("id, status")
      .eq("id", data.requestId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!allowed) throw new Error("Receipt not available for this payment.");
    if (allowed.status !== "confirmed")
      throw new Error("A receipt is issued only after the payment is confirmed.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { buildReceipt } = await import("./receipts.server");
    return buildReceipt(supabaseAdmin, data.requestId);
  });

/** Customer receipt: the payment link token is the capability. */
export const getPublicReceipt = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => byTokenSchema.parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: request } = await supabaseAdmin
      .from("payment_requests")
      .select("id")
      .eq("public_token", data.token)
      .maybeSingle();
    if (!request) return null;
    const { buildReceipt } = await import("./receipts.server");
    return buildReceipt(supabaseAdmin, request.id);
  });
