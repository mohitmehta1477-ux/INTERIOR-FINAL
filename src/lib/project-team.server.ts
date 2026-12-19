import { deliverEmail } from "./email.server";
import { escapeHtml } from "./quotations.server";
import { type DbClient } from "@/lib/db-client";

export interface ContactPerson {
  name: string;
  phone: string | null;
  designation?: string | null;
  roleNote?: string | null;
}

type MinimalClient = DbClient;

/**
 * Tells the customer who is handling their project now, with the name and
 * phone number of every person on the team. Never throws — email must not
 * break an assignment.
 */
export async function emailProjectTeamToCustomer(
  client: MinimalClient,
  input: {
    projectId: string;
    headline: string;
    intro: string;
    people: ContactPerson[];
  },
): Promise<boolean> {
  try {
    const { data: project } = await client
      .from("projects")
      .select("id, name, customer_name, customer_email, notify_customer")
      .eq("id", input.projectId)
      .maybeSingle();
    // Respect the customer's "email me project updates" switch.
    if (!project?.customer_email || project.notify_customer === false) return false;

    const rows = input.people
      .map(
        (p) => `<tr>
          <td style="padding:6px 12px 6px 0"><strong>${escapeHtml(p.name)}</strong>${
            p.designation || p.roleNote
              ? `<br /><span style="color:#6b6763;font-size:12px">${escapeHtml(
                  p.roleNote || p.designation || "",
                )}</span>`
              : ""
          }</td>
          <td style="padding:6px 0">${
            p.phone
              ? `<a href="tel:${escapeHtml(p.phone)}" style="color:#1f1d1a">${escapeHtml(p.phone)}</a>`
              : '<span style="color:#8a8378">Phone not shared</span>'
          }</td>
        </tr>`,
      )
      .join("");

    return await deliverEmail({
      to: project.customer_email,
      fromLocal: "projects",
      subject: `${input.headline} — ${project.name}`,
      html: `
        <div style="font-family:Arial,Helvetica,sans-serif;padding:24px;color:#1f1d1a">
          <h2 style="margin:0 0 12px">${escapeHtml(input.headline)}</h2>
          <p style="margin:0 0 12px">Hello ${escapeHtml(project.customer_name ?? "there")}, ${escapeHtml(
            input.intro,
          )}</p>
          <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 12px">${rows}</table>
          <p style="margin:0;color:#6b6763">You can reach them directly for anything about ${escapeHtml(
            project.name,
          )}.</p>
          <p style="margin:24px 0 0;color:#6b6763">Interior Home Expert</p>
        </div>`,
      text: `${input.headline} — ${project.name}. ${input.people
        .map((p) => `${p.name}${p.phone ? ` (${p.phone})` : ""}`)
        .join(", ")}`,
      idempotencyKey: `project-team-${input.projectId}-${Date.now()}`,
    });
  } catch {
    return false;
  }
}
