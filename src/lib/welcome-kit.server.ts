import { deliverEmail } from "./email.server";

const esc = (v: string) =>
  v.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c,
  );

/**
 * "Welcome kit" sent the moment a customer approves a quotation: what happens
 * next, who their point of contact is and what we need from them.
 * Never throws — approving a quotation must not fail because of email.
 */
export async function sendWelcomeKit(input: {
  leadId: string;
  quoteNumber: string;
}): Promise<boolean> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin;

    const { data: lead } = await admin
      .from("leads")
      .select("id, name, email, assigned_to")
      .eq("id", input.leadId)
      .maybeSingle();
    if (!lead?.email) return false;

    let contact = "your design manager";
    let contactPhone = "";
    if (lead.assigned_to) {
      const { data: owner } = await admin
        .from("profiles")
        .select("full_name, phone")
        .eq("id", lead.assigned_to)
        .maybeSingle();
      if (owner?.full_name) contact = owner.full_name;
      if (owner?.phone) contactPhone = owner.phone;
    }

    const steps = [
      "Advance payment confirmation by our finance team.",
      "Kick-off call and site measurement scheduling.",
      "Design presentation and approval.",
      "Execution updates on your customer portal.",
    ];
    const documents = [
      "Floor plan / layout (if available)",
      "Society NOC or permission letter (for on-site work)",
      "Contact number of the person available at site",
    ];

    const html = `
      <div style="font-family:Arial,Helvetica,sans-serif;background:#ffffff;padding:24px;color:#1f1d1a">
        <h2 style="margin:0 0 12px">Welcome aboard, ${esc(lead.name)}!</h2>
        <p style="margin:0 0 12px">Thank you for approving quotation <strong>${esc(input.quoteNumber)}</strong>. Here is what happens next.</p>
        <h3 style="margin:18px 0 8px;font-size:15px">Your project timeline</h3>
        <ol style="margin:0 0 12px;padding-left:18px">${steps.map((s) => `<li style="margin:0 0 6px">${esc(s)}</li>`).join("")}</ol>
        <h3 style="margin:18px 0 8px;font-size:15px">Your point of contact</h3>
        <p style="margin:0 0 12px">${esc(contact)}${contactPhone ? ` — ${esc(contactPhone)}` : ""}</p>
        <h3 style="margin:18px 0 8px;font-size:15px">What we need from you</h3>
        <ul style="margin:0 0 12px;padding-left:18px">${documents.map((d) => `<li style="margin:0 0 6px">${esc(d)}</li>`).join("")}</ul>
        <p style="margin:24px 0 0;color:#6b6763">Interior Home Expert</p>
      </div>`;

    return await deliverEmail({
      to: lead.email,
      fromLocal: "notifications",
      subject: `Welcome aboard — ${input.quoteNumber}`,
      html,
      text: [
        `Welcome aboard, ${lead.name}!`,
        `Thank you for approving quotation ${input.quoteNumber}.`,
        `Timeline: ${steps.join(" ")}`,
        `Your point of contact: ${contact}${contactPhone ? ` (${contactPhone})` : ""}`,
        `What we need: ${documents.join("; ")}`,
      ].join("\n\n"),
      idempotencyKey: `welcome-kit-${input.quoteNumber}`,
    });
  } catch (err) {
    console.error("[welcome-kit] send failed", err);
    return false;
  }
}
