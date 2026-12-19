import { deliverEmail } from "./email.server";

/** Random URL-safe token for the public quotation link. */
export function makeToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function makeQuoteNumber(customerName?: string | null): string {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  // Customer name as the suffix, cleaned to plain letters/digits.
  const name =
    (customerName ?? "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 14) || "QT";
  return `QT-${stamp}-${name}`;
}

export function makePassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

export function inr(value: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value || 0);
}

export function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c,
  );
}

const shell = (body: string) => `
  <div style="font-family:Arial,Helvetica,sans-serif;background:#ffffff;padding:24px;color:#1f1d1a">
    ${body}
    <p style="margin:24px 0 0;color:#6b6763">Interior Home Expert</p>
  </div>`;

/** Sends the quotation link with approve / deny actions. */
export async function sendQuotationEmail(input: {
  to: string;
  name: string;
  quoteNumber: string;
  total: number;
  advance: number;
  items: { name: string; amount: number }[];
  link: string;
  schedule?: unknown;
}): Promise<boolean> {
  const sched = (Array.isArray(input.schedule) ? input.schedule : [])
    .filter((s) => s && typeof s === "object" && "stage" in s)
    .map((s) => ({ stage: String(s.stage), amount: Number(s.amount) || 0 }));
  const single = sched.length <= 1 && input.advance >= input.total - 1;
  const payRows = sched.length > 1
    ? sched.map((s, i) => `<tr><td style="padding:2px 0">Part ${i + 1}: ${escapeHtml(s.stage)}</td><td style="padding:2px 0;text-align:right">${inr(s.amount)}</td></tr>`).join("")
    : `<tr><td style="padding:2px 0">${single ? "Full payment" : escapeHtml(sched[0]?.stage ?? "Advance to start work")}</td><td style="padding:2px 0;text-align:right">${inr(single ? input.total : input.advance)}</td></tr>`;
  const rows = input.items
    .map(
      (i) =>
        `<tr><td style="padding:6px 0">${escapeHtml(i.name)}</td><td style="padding:6px 0;text-align:right">${inr(i.amount)}</td></tr>`,
    )
    .join("");

  return deliverEmail({
      to: input.to,
      fromLocal: "quotations",
      subject: `Your quotation ${input.quoteNumber}`,
      html: shell(`
        <h2 style="margin:0 0 12px">Hello ${escapeHtml(input.name)},</h2>
        <p style="margin:0 0 12px">Here is your quotation <strong>${escapeHtml(input.quoteNumber)}</strong>.</p>
        <table style="width:100%;border-collapse:collapse;margin:0 0 12px">${rows}
          <tr><td style="padding:8px 0;border-top:1px solid #e5e1dc"><strong>Total</strong></td><td style="padding:8px 0;border-top:1px solid #e5e1dc;text-align:right"><strong>${inr(input.total)}</strong></td></tr>
          ${payRows}
        </table>
        <p style="margin:0 0 16px">Open the quotation to download the PDF and approve or deny it:</p>
        <p style="margin:0 0 12px"><a href="${input.link}" style="background:#1f1d1a;color:#ffffff;padding:12px 20px;border-radius:6px;text-decoration:none">View quotation</a></p>
        <p style="margin:0;color:#6b6763;font-size:12px">${escapeHtml(input.link)}</p>`),
      text: `Hello ${input.name}, your quotation ${input.quoteNumber} totals ${inr(input.total)} ${single ? "as a single full payment" : `with an advance of ${inr(input.advance)}`}. View and approve it here: ${input.link}`,
      idempotencyKey: `quotation-${input.quoteNumber}`,
  });
}

/** Sends portal login credentials once the advance is paid. */
export async function sendCustomerCredentialsEmail(input: {
  to: string;
  name: string;
  password: string | null;
  projectName: string;
  portalUrl: string;
}): Promise<boolean> {
  const credentials = input.password
    ? `<p style="margin:0 0 12px">Email: <strong>${escapeHtml(input.to)}</strong><br/>Password: <strong>${escapeHtml(input.password)}</strong></p>`
    : `<p style="margin:0 0 12px">Sign in with your existing password for <strong>${escapeHtml(input.to)}</strong>.</p>`;

  return deliverEmail({
      to: input.to,
      fromLocal: "projects",
      subject: `Your project is live — ${input.projectName}`,
      html: shell(`
        <h2 style="margin:0 0 12px">Welcome aboard, ${escapeHtml(input.name)}!</h2>
        <p style="margin:0 0 12px">We received your payment and created your project <strong>${escapeHtml(input.projectName)}</strong>.</p>
        ${credentials}
        <p style="margin:0 0 12px"><a href="${input.portalUrl}" style="background:#1f1d1a;color:#ffffff;padding:12px 20px;border-radius:6px;text-decoration:none">Open your project portal</a></p>`),
      text: `Welcome aboard, ${input.name}! Your project ${input.projectName} is live. Sign in at ${input.portalUrl}${input.password ? ` with ${input.to} / ${input.password}` : ""}.`,
      idempotencyKey: `project-welcome-${input.projectName}-${input.to}`,
  });
}
