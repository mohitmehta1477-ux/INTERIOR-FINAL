import { deliverEmail } from "./email.server";

import { escapeHtml, inr } from "./quotations.server";
import { toNumber } from "@/lib/checked";
import { type DbClient } from "@/lib/db-client";

export interface UpdateInput {
  projectId: string;
  eventType: string;
  title: string;
  body?: string | null;
  amount?: number | null;
  actorId?: string | null;
}

type MinimalClient = DbClient;

/**
 * Records a customer-visible project update and emails the customer a
 * confirmation. The same entry shows up in the customer portal timeline.
 */
export async function recordProjectUpdate(
  client: MinimalClient,
  input: UpdateInput,
): Promise<void> {
  const { data: project } = await client
    .from("projects")
    .select("id, name, customer_name, customer_email, notify_customer")
    .eq("id", input.projectId)
    .maybeSingle();

  let emailSent = false;
  // The customer can switch project emails off from their portal.
  if (project?.customer_email && project.notify_customer !== false) {
    const amountLine =
      input.amount != null
        ? `<p style="margin:0 0 12px">Amount: <strong>${inr(toNumber(input.amount))}</strong></p>`
        : "";
    try {
      emailSent = await deliverEmail({
          to: project.customer_email,
          fromLocal: "projects",
          subject: `${input.title} — ${project.name}`,
          html: `
            <div style="font-family:Arial,Helvetica,sans-serif;background:#ffffff;padding:24px;color:#1f1d1a">
              <h2 style="margin:0 0 12px">${escapeHtml(input.title)}</h2>
              <p style="margin:0 0 12px">Hello ${escapeHtml(project.customer_name ?? "there")}, here is an update on your project <strong>${escapeHtml(project.name)}</strong>.</p>
              ${input.body ? `<p style="margin:0 0 12px">${escapeHtml(input.body)}</p>` : ""}
              ${amountLine}
              <p style="margin:0;color:#6b6763">You can also see this in your project portal.</p>
              <p style="margin:24px 0 0;color:#6b6763">Interior Home Expert</p>
            </div>`,
          text: `${input.title} — ${project.name}. ${input.body ?? ""}`,
          idempotencyKey: `project-update-${input.projectId}-${input.eventType}-${Date.now()}`,
      });
    } catch {
      emailSent = false;
    }
  }

  await client.from("project_updates").insert({
    project_id: input.projectId,
    event_type: input.eventType,
    title: input.title,
    body: input.body ?? null,
    amount: input.amount ?? null,
    actor_id: input.actorId ?? null,
    email_sent: emailSent,
    is_internal: false,
  });
}
