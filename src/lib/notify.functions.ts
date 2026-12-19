import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const schema = z.object({
  title: z.string().min(1).max(200),
  lines: z.array(z.string().min(1).max(1000)).min(1).max(20),
  /** Explicit email recipients. */
  emails: z.array(z.string().email()).max(20).optional(),
  /** Profile ids whose email should also receive the notification. */
  userIds: z.array(z.string().uuid()).max(20).optional(),
  /** Also send to every super admin. */
  toSuperAdmins: z.boolean().optional(),
  /** Send to users holding one of these roles. */
  roles: z.array(z.string().min(1).max(60)).max(12).optional(),
  /** Send to the heads of these departments. */
  departmentIds: z.array(z.string().uuid()).max(12).optional(),
  idempotencyKey: z.string().max(200).optional(),
});

/** Sends an internal notification email about an app event. Signed-in users only. */
export const notifyEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => schema.parse(input))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { notifyStaff } = await import("./notify.server");

    const emails = new Set<string>(data.emails ?? []);

    const { emailsForDepartmentHeads, emailsForRoles, emailsForUserIds } = await import(
      "./notification-recipients.server"
    );
    const [people, roleEmails, headEmails] = await Promise.all([
      emailsForUserIds(supabaseAdmin, data.userIds ?? []),
      emailsForRoles(supabaseAdmin, [
        ...(data.roles ?? []),
        ...(data.toSuperAdmins ? ["super_admin"] : []),
      ]),
      emailsForDepartmentHeads(supabaseAdmin, data.departmentIds ?? []),
    ]);
    for (const email of [...people, ...roleEmails, ...headEmails]) emails.add(email);

    const sent = await notifyStaff({
      to: [...emails],
      title: data.title,
      lines: data.lines,
      ...(data.idempotencyKey ? { idempotencyKey: data.idempotencyKey } : {}),
    });
    return { sent, recipients: emails.size };
  });
