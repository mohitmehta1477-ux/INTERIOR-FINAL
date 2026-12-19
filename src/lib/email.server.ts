import { BRAND_NAME, emailLogoUrl } from "./brand";


/**
 * Single email transport for the whole app.
 *
 * Uses the linked Google Workspace mailbox. Falls back to the managed email
 * sender when a verified domain is configured. Returns false instead of
 * throwing when nothing is configured.
 */
export type DeliverEmailInput = {
  to: string | string[];
  /** Mailbox name used when sending from your own domain, e.g. "quotations". */
  fromLocal?: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  idempotencyKey?: string;
};

const GOOGLE_SENDER = "sales@interiorhomeexpert.com";

function base64Url(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function isAscii(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) if (value.charCodeAt(i) > 0x7f) return false;
  return true;
}

function encodedHeader(value: string): string {
  return isAscii(value)
    ? value
    : `=?UTF-8?B?${base64Url(value).replace(/-/g, "+").replace(/_/g, "/")}?=`;
}

function rawGoogleMessage(input: DeliverEmailInput, to: string): string {
  const headers = [
    `From: ${BRAND_NAME} <${GOOGLE_SENDER}>`,
    `To: ${to}`,
    `Subject: ${encodedHeader(input.subject)}`,
    "MIME-Version: 1.0",
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: 8bit",
    ...(input.replyTo ? [`Reply-To: ${input.replyTo}`] : []),
  ];
  return base64Url(`${headers.join("\r\n")}\r\n\r\n${input.html}`);
}

/** Wraps any email body in the branded shell (logo header + footer). */
export function brandEmailShell(html: string): string {
  if (html.includes("data-brand-shell")) return html;
  return `<div data-brand-shell style="background:#f7f5f2;padding:24px 0;font-family:Arial,Helvetica,sans-serif">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e8e3dc;border-radius:12px">
      <tr>
        <td style="padding:24px 24px 8px;text-align:center;border-bottom:1px solid #f0ece6">
          <img src="${emailLogoUrl()}" alt="${BRAND_NAME}" width="220" style="display:inline-block;max-width:220px;height:auto;border:0" />
        </td>
      </tr>
      <tr><td style="padding:8px 8px 0">${html}</td></tr>
      <tr>
        <td style="padding:16px 24px 24px;text-align:center;color:#8a8378;font-size:11px">
          ${BRAND_NAME} · Quality Matters
        </td>
      </tr>
    </table>
  </div>`;
}

export async function deliverEmail(input: DeliverEmailInput): Promise<boolean> {
  const to = Array.isArray(input.to) ? input.to : [input.to];
  const fromLocal = input.fromLocal ?? "no-reply";
  input = { ...input, html: brandEmailShell(input.html) };


  const lovableApiKey = process.env["LOVABLE_API_KEY"];
  const gmailKey = process.env["GOOGLE_MAIL_API_KEY"];
  if (lovableApiKey && gmailKey) {
    for (const recipient of new Set(to.map((email) => email.trim().toLowerCase()))) {
      const response = await fetch(
        "https://connector-gateway.lovable.dev/google_mail/gmail/v1/users/me/messages/send",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${lovableApiKey}`,
            "X-Connection-Api-Key": gmailKey,
          },
          body: JSON.stringify({ raw: rawGoogleMessage(input, recipient) }),
        },
      );
      if (!response.ok) {
        const body = await response.text();
        console.error(`Gmail send failed [${response.status}]: ${body}`);
        throw new Error(`Email send failed [${response.status}]: ${body}`);
      }
    }
    return true;
  }

  const apiKey = process.env["LOVABLE_API_KEY"];
  const senderDomain = process.env["SENDER_DOMAIN"];
  if (!apiKey || !senderDomain) {
    console.warn(
      `[email] Skipped "${input.subject}" to ${to.join(", ")} — no sender domain configured (set SENDER_DOMAIN or RESEND_API_KEY).`,
    );
    return false;
  }


  const { sendLovableEmail } = await import("@lovable.dev/email-js");
  for (const recipient of new Set(to.map((email) => email.trim().toLowerCase()))) {
    await sendLovableEmail(
    {
      to: recipient,
      from: `${fromLocal}@${senderDomain}`,
      sender_domain: senderDomain,
      subject: input.subject,
      html: input.html,
      text: input.text ?? input.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
      ...(input.idempotencyKey ? { idempotency_key: input.idempotencyKey } : {}),

    },
    { apiKey },
    );
  }
  return true;
}

/** Convenience wrapper kept for direct one-off sends (e.g. test email). */
export async function sendEmail(input: {
  to: string | string[];
  subject: string;
  html: string;
  replyTo?: string;
}) {
  const ok = await deliverEmail({ ...input, fromLocal: "no-reply" });
  if (!ok) throw new Error("Email sending is not configured");
  return { id: "sent" };
}
