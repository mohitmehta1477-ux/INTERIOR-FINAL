import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { toText } from "@/lib/checked";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Sends a warm "we're here whenever you need us" note to the customer of a closed lead. */
export const sendLeadClosureEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ leadId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: lead } = await context.supabase
      .from("leads")
      .select("*")
      .eq("id", data.leadId)
      .maybeSingle();
    const row = lead as Record<string, unknown> | null;
    const email = typeof row?.['email'] === "string" ? row['email'].trim() : "";
    if (!row || row['status'] !== "lost" || !email) return { sent: false };
    const name = esc(toText(row['name'] ?? row['full_name'] ?? "there"));
    const { deliverEmail } = await import("./email.server");
    const sent = await deliverEmail({
      to: email,
      fromLocal: "sales",
      subject: "Thank you for considering Interior Home Expert",
      idempotencyKey: `lead-closure-${data.leadId}`,
      html: `<div style="padding:16px 20px;color:#2b2722;font-size:14px;line-height:1.6">
        <p>Dear ${name},</p>
        <p>Thank you for reaching out to us and for the time you shared with our team. It was a pleasure understanding your space and your ideas.</p>
        <p>We understand that the timing may not be right at the moment. Whenever you are ready to plan your interiors, construction or renovation, we would be happy to help — just reply to this email or call us, and we'll pick up right where we left off.</p>
        <p>Wishing you the very best for your home.</p>
        <p style="margin-top:20px">Warm regards,<br/><strong>Team Interior Home Expert</strong><br/>sales@interiorhomeexpert.com</p>
      </div>`,
    });
    return { sent };
  });
