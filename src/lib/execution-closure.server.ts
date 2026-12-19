import { deliverEmail } from "./email.server";
import { type DbClient } from "@/lib/db-client";

const escape = (value: string) => value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

/** Final documents and issued receipts remain behind the customer's portal login. */
export async function sendExecutionClosureEmail(admin: DbClient, project: { id: string; name: string; customer_email: string; customer_name: string | null }, handoverId: string) {
  try {
    const origin = process.env["PUBLIC_SITE_URL"] || "https://crm.interiorhomeexpert.com";
    const sent = await deliverEmail({
      to: project.customer_email,
      subject: `Project completed — ${project.name}`,
      html: `<div style="font-family:Arial,Helvetica,sans-serif;line-height:1.6"><p>Dear ${escape(project.customer_name || "Customer")},</p><p>Thank you for approving the final site handover of <b>${escape(project.name)}</b>. Your project is now complete.</p><p>Your final project documents are available under Handover, and your payment records remain available under Payments in your portal.</p><p>If you need any assistance, you can contact your project team or raise an issue through your portal.</p><p><a href="${origin}/portal">Open my project portal</a></p><p>Thank you for choosing Interior Home Expert.</p></div>`,
      idempotencyKey: `execution-closure-${handoverId}`,
    });
    await admin.from("project_updates").update({ email_sent: sent }).eq("project_id", project.id).eq("event_type", "execution_final_decided");
    return sent;
  } catch (error) {
    console.error("Execution closure email failed", error);
    return false;
  }
}