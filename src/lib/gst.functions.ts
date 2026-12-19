import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const waiverSchema = z.object({
  leadId: z.string().uuid(),
  reason: z.string().min(3).max(500),
});

/**
 * GST is on by default on every quotation. When a sales user switches it off
 * they must send this request so their manager (and super admins) know why.
 */
export const requestGstWaiver = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => waiverSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: lead } = await supabase
      .from("leads")
      .select("id, name")
      .eq("id", data.leadId)
      .maybeSingle();
    if (!lead) throw new Error("Lead not found or not visible to you.");

    const { approverFor } = await import("./discounts.server");
    const approverId = await approverFor(supabase, userId);

    const { data: me } = await supabase
      .from("profiles")
      .select("full_name, email")
      .eq("id", userId)
      .maybeSingle();
    const who = me?.full_name || me?.email || "A sales user";

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const title = `GST removal request — ${lead.name}`;
    const body = `${who} wants to send a quotation without GST. Reason: ${data.reason.trim()}`;

    if (approverId) {
      await supabaseAdmin.from("notifications").insert({
        user_id: approverId,
        is_read: false,
        title,
        body,
        link: "/leads",
      });
      const { data: head } = await supabaseAdmin
        .from("profiles")
        .select("email")
        .eq("id", approverId)
        .maybeSingle();
      if (head?.email) {
        const { notifyStaff } = await import("./notify.server");
        await notifyStaff({
          to: head.email,
          title,
          lines: [body, "Review it with the sales user before the quotation goes out."],
          idempotencyKey: `gst-waiver-${lead.id}-${Date.now()}`,
        });
      }
    }

    await supabaseAdmin.rpc("notify_super_admins", {
      _title: title,
      _body: body,
      _link: "/leads",
    });

    return { ok: true, approverId };
  });
