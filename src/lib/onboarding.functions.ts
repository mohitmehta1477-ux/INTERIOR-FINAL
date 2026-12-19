import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { isFilledString } from "@/lib/checked";

const schema = z.object({ email: z.string().email() });

/**
 * Welcomes a freshly registered employee by email and tells the super admins
 * that a new account was created. Only fires for accounts created in the last
 * 10 minutes, so it cannot be used to email arbitrary addresses.
 */
export const announceNewEmployee = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => schema.parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin;

    const { data: profile } = await admin
      .from("profiles")
      .select("id, full_name, email, created_at")
      .eq("email", data.email)
      .maybeSingle();
    if (!profile?.email) return { sent: false };
    const age = Date.now() - new Date(profile.created_at).getTime();
    if (age > 10 * 60 * 1000) return { sent: false };

    const { notifyStaff } = await import("./notify.server");
    const name = profile.full_name || "there";

    await notifyStaff({
      to: profile.email,
      title: "Welcome to Interior Home Expert CRM",
      lines: [
        `Hello ${name}, your account is active.`,
        "You will now receive emails for every lead assigned to you, follow-up reminders, quotation and payment updates, project handovers and HR updates.",
        "Please keep your follow-ups updated daily — idle leads are highlighted for your head after one day.",
      ],
      idempotencyKey: `welcome-${profile.id}`,
    });

    // Heads-up for the admins.
    const { data: admins } = await admin
      .from("user_roles")
      .select("user_id")
      .eq("role", "super_admin");
    const ids = (admins ?? []).map((a) => a.user_id);
    if (ids.length) {
      const { data: rows } = await admin.from("profiles").select("email").in("id", ids);
      const emails = (rows ?? []).map((r) => r.email).filter(isFilledString);
      if (emails.length) {
        await notifyStaff({
          to: emails,
          title: `New employee registered: ${name}`,
          lines: [
            `${name} (${profile.email}) just registered in the CRM.`,
            "Assign their team and designation in Settings → Users.",
          ],
          idempotencyKey: `new-employee-${profile.id}`,
        });
      }
    }

    return { sent: true };
  });
