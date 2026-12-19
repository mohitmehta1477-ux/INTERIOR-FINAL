/** Server-only helpers for customer payment links (/pay/:token). */

import { BRAND_NAME } from "./brand";

/** URL-safe random token for the public payment page. */
export function newPaymentToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function paymentLinkFor(origin: string, token: string): string {
  return `${origin.replace(/\/$/, "")}/pay/${token}`;
}

const inr = (n: number) =>
  "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n || 0);

/** Sends the "please pay" email. Never throws — email must not break the flow. */
export async function sendPaymentLinkEmail(input: {
  to: string;
  name: string | null;
  amount: number;
  link: string;
  note?: string | null;
  projectName?: string | null;
}): Promise<boolean> {
  try {
    const { deliverEmail } = await import("./email.server");
    const html = `
      <div style="padding:8px 16px 24px;color:#2b2620;font-size:15px;line-height:1.6">
        <p>Hi ${input.name || "there"},</p>
        <p>
          Here is your secure payment link for
          ${input.projectName ? `<strong>${input.projectName}</strong>` : "your project"}.
        </p>
        <p style="font-size:22px;font-weight:700;margin:16px 0">${inr(input.amount)}</p>
        ${input.note ? `<p style="color:#6b6459">${input.note}</p>` : ""}
        <p style="margin:24px 0">
          <a href="${input.link}"
             style="background:#1f1b16;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;display:inline-block">
            Pay now
          </a>
        </p>
        <p style="color:#6b6459;font-size:13px">
          You can pay by UPI or bank transfer and upload the payment screenshot on that page.
          Our finance team verifies every payment before it is marked received.
        </p>
        <p style="color:#8a8378;font-size:12px;word-break:break-all">${input.link}</p>
        <p style="margin-top:20px">— Team ${BRAND_NAME}</p>
      </div>`;
    return await deliverEmail({
      to: input.to,
      fromLocal: "payments",
      subject: `Payment link — ${inr(input.amount)}`,
      html,
    });
  } catch (error) {
    console.error("[payment-link] email failed", error);
    return false;
  }
}
