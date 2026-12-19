import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const testSchema = z.object({
  to: z.string().email(),
  subject: z.string().min(1).max(200).optional(),
  message: z.string().min(1).max(5000).optional(),
});

/** Sends a test email through Resend. Signed-in users only. */
export const sendTestEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => testSchema.parse(input))
  .handler(async ({ data }) => {
    const { sendEmail } = await import("./email.server");
    const result = await sendEmail({
      to: data.to,
      subject: data.subject ?? "Test email",
      html: `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.6">
        <p>${data.message ?? "This is a test email from your CRM."}</p>
      </div>`,
    });
    return { id: result.id };
  });
