import { deliverEmail } from "./email.server";

/**
 * Sends the "enquiry received" confirmation.
 * Returns false (without throwing) when email sending is not configured yet —
 * the enquiry itself must never fail because of email.
 */
export async function sendEnquiryConfirmation({
  to,
  name,
  leadCode,
}: {
  to: string;
  name: string;
  leadCode: string;
}): Promise<boolean> {
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;background:#ffffff;padding:24px;color:#1f1d1a">
      <h2 style="margin:0 0 12px">Thank you, ${escapeHtml(name)}!</h2>
      <p style="margin:0 0 12px">You have successfully filled the enquiry form.</p>
      <p style="margin:0 0 12px">Your Lead ID is <strong>${escapeHtml(leadCode)}</strong>. Please keep it for reference — our design team will contact you shortly.</p>
      <p style="margin:24px 0 0;color:#6b6763">Interior Home Expert</p>
    </div>`;

  return deliverEmail({
      to,
      fromLocal: "enquiries",
      subject: `Enquiry received — ${leadCode}`,
      html,
      text: `Thank you, ${name}! You have successfully filled the enquiry form. Your Lead ID is ${leadCode}. Our design team will contact you shortly.`,
      idempotencyKey: `enquiry-${leadCode}`,
  });
}

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c,
  );
}
