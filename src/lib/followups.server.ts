import { deliverEmail } from "./email.server";
import { escapeHtml } from "./quotations.server";

const prettyDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

/** Tells the client when the team will get back to them next. */
export async function sendFollowUpEmail(input: {
  to: string;
  name: string;
  date: string;
  ownerName: string;
  note?: string | null;
}): Promise<boolean> {
  const when = prettyDate(input.date);
  return deliverEmail({
    to: input.to,
    fromLocal: "followups",
    subject: `We'll connect with you on ${when}`,
    html: `
      <div style="font-family:Arial,Helvetica,sans-serif;color:#1f1d1a">
        <h2 style="margin:0 0 12px">Hello ${escapeHtml(input.name)},</h2>
        <p style="margin:0 0 12px">Thank you for your time. Your next follow-up is scheduled for <strong>${escapeHtml(when)}</strong>.</p>
        ${input.note ? `<p style="margin:0 0 12px;background:#f6f4f1;padding:12px;border-radius:6px">${escapeHtml(input.note)}</p>` : ""}
        <p style="margin:0 0 12px">${escapeHtml(input.ownerName)} from our design team will reach out to you then. Feel free to reply to this email with any questions in the meantime.</p>
        <p style="margin:24px 0 0;color:#6b6763">Interior Home Expert</p>
      </div>`,
    text: `Hello ${input.name}, your next follow-up with Interior Home Expert is scheduled for ${when}.${input.note ? ` Note: ${input.note}` : ""}`,
    idempotencyKey: `followup-${input.to}-${input.date}`,
  });
}
