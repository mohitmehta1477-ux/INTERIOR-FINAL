import { deliverEmail } from "./email.server";
import { escapeHtml } from "./quotations.server";

const shell = (title: string, lines: string[]) => `
  <div style="font-family:Arial,Helvetica,sans-serif;background:#ffffff;padding:24px;color:#1f1d1a">
    <h2 style="margin:0 0 12px">${escapeHtml(title)}</h2>
    ${lines.map((l) => `<p style="margin:0 0 10px">${l}</p>`).join("")}
    <p style="margin:24px 0 0;color:#6b6763">Interior Home Expert</p>
  </div>`;

export interface StaffNotification {
  to: string | string[];
  title: string;
  /** Already-escaped-safe plain lines; they are escaped here. */
  lines: string[];
  idempotencyKey?: string;
}

/**
 * Sends an internal (staff-facing) notification email.
 * Never throws — app actions must not fail because of email.
 */
export async function notifyStaff(input: StaffNotification): Promise<boolean> {
  const recipients = (Array.isArray(input.to) ? input.to : [input.to]).filter(Boolean);
  if (recipients.length === 0) return false;
  try {
    return await deliverEmail({
      to: recipients,
      fromLocal: "notifications",
      subject: input.title,
      html: shell(
        input.title,
        input.lines.map((l) => escapeHtml(l)),
      ),
      text: `${input.title}\n\n${input.lines.join("\n")}`,
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    });
  } catch (err) {
    console.error("[notify] send failed", err);
    return false;
  }
}
