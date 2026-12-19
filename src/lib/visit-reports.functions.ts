import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const BUCKET = "project-files";
const CATEGORY = "site_visit";

const sendSchema = z.object({
  projectId: z.string().uuid(),
  requestId: z.string().uuid(),
  visitDate: z.string().min(8).max(20),
  notes: z.string().trim().min(3).max(3000),
  photos: z
    .array(
      z.object({
        name: z.string().max(200),
        type: z.string().regex(/^image\/(png|jpe?g|webp)$/),
        dataBase64: z.string().max(8_000_000),
      }),
    )
    .max(6),
});

/** Team records a site visit (notes + photos); customer gets an email and sees it in the portal. */
export const sendVisitReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => sendSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: allowed } = await context.supabase.rpc("can_manage_project", {
      _user: context.userId,
      _project: data.projectId,
    });
    if (!allowed) throw new Error("You can't add a visit report to this project.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: approved } = await supabaseAdmin
      .from("site_visit_requests")
      .select("id")
      .eq("id", data.requestId)
      .eq("project_id", data.projectId)
      .eq("status", "approved")
      .is("used_at", null)
      .maybeSingle();
    if (!approved) throw new Error("This site visit is not approved by the team head yet.");
    await supabaseAdmin
      .from("site_visit_requests")
      .update({ used_at: new Date().toISOString() })
      .eq("id", approved.id);
    const { deliverEmail } = await import("./email.server");
    const { escapeHtml } = await import("./quotations.server");

    const { data: project } = await supabaseAdmin
      .from("projects")
      .select("id, name, customer_name, customer_email, notify_customer")
      .eq("id", data.projectId)
      .maybeSingle();
    if (!project) throw new Error("Project not found");

    const reportKey = crypto.randomUUID();
    const signed: string[] = [];
    for (const [i, p] of data.photos.entries()) {
      const ext = p.type.split("/")[1]!.replace("jpeg", "jpg");
      const path = `${data.projectId}/visits/${reportKey}/${i + 1}.${ext}`;
      const bytes = Uint8Array.from(atob(p.dataBase64), (c) => c.charCodeAt(0));
      const { error } = await supabaseAdmin.storage
        .from(BUCKET)
        .upload(path, bytes, { contentType: p.type });
      if (error) throw new Error(`Photo upload failed: ${error.message}`);
      await supabaseAdmin.from("project_files").insert({
        project_id: data.projectId,
        category: CATEGORY,
        title: reportKey,
        file_name: p.name || `photo-${i + 1}.${ext}`,
        storage_path: path,
        content_type: p.type,
        size_bytes: bytes.length,
        is_customer_visible: true,
        uploaded_by: context.userId,
      });
      const { data: s } = await supabaseAdmin.storage
        .from(BUCKET)
        .createSignedUrl(path, 60 * 60 * 24 * 30);
      if (s?.signedUrl) signed.push(s.signedUrl);
    }

    const dateLabel = new Date(data.visitDate).toLocaleDateString("en-IN", { dateStyle: "medium" });
    let emailSent = false;
    if (project.customer_email && project.notify_customer !== false) {
      try {
        emailSent = await deliverEmail({
          to: project.customer_email,
          fromLocal: "projects",
          subject: `Site visit report (${dateLabel}) — ${project.name}`,
          html: `
            <div style="font-family:Arial,Helvetica,sans-serif;padding:24px;color:#1f1d1a">
              <h2 style="margin:0 0 12px">Site visit report</h2>
              <p style="margin:0 0 12px">Hello ${escapeHtml(project.customer_name ?? "there")}, our team visited the site for <strong>${escapeHtml(project.name)}</strong> on ${escapeHtml(dateLabel)}.</p>
              <p style="margin:0 0 16px;white-space:pre-line">${escapeHtml(data.notes)}</p>
              ${signed
                .map(
                  (u) =>
                    `<a href="${u}"><img src="${u}" width="260" style="max-width:260px;border-radius:8px;margin:0 8px 8px 0;border:1px solid #e8e3dc" alt="Site photo" /></a>`,
                )
                .join("")}
              <p style="margin:16px 0 0;color:#6b6763">You can also see this report in your project portal.</p>
            </div>`,
          text: `Site visit report ${dateLabel} — ${project.name}\n\n${data.notes}`,
          idempotencyKey: `visit-report-${reportKey}`,
        });
      } catch (err) {
        console.error("[visit-report] email failed", err);
      }
    }

    await supabaseAdmin.from("project_updates").insert({
      project_id: data.projectId,
      event_type: CATEGORY,
      title: `Site visit report — ${dateLabel}`,
      body: `${data.notes}\n[report:${reportKey}]`,
      actor_id: context.userId,
      email_sent: emailSent,
      is_internal: false,
    });

    return { ok: true, emailSent, photos: signed.length };
  });

/** Visit reports with viewable photo links, for team and the project's customer. */
export const listVisitReports = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ projectId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: ok } = await context.supabase.rpc("can_see_project", {
      _user: context.userId,
      _project: data.projectId,
    });
    if (!ok) return [];
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: updates }, { data: files }] = await Promise.all([
      supabaseAdmin
        .from("project_updates")
        .select("id, title, body, created_at")
        .eq("project_id", data.projectId)
        .eq("event_type", CATEGORY)
        .order("created_at", { ascending: false }),
      supabaseAdmin
        .from("project_files")
        .select("title, storage_path")
        .eq("project_id", data.projectId)
        .eq("category", CATEGORY),
    ]);
    const out = [];
    for (const u of updates ?? []) {
      const key = /\[report:([\w-]+)\]/.exec(u.body ?? "")?.[1];
      const paths = (files ?? []).filter((f) => key && f.title === key).map((f) => f.storage_path);
      const photos: string[] = [];
      if (paths.length) {
        const { data: s } = await supabaseAdmin.storage.from(BUCKET).createSignedUrls(paths, 3600);
        for (const x of s ?? []) if (x.signedUrl) photos.push(x.signedUrl);
      }
      out.push({
        id: u.id,
        title: u.title,
        notes: (u.body ?? "").replace(/\n?\[report:[\w-]+\]/, ""),
        created_at: u.created_at,
        photos,
      });
    }
    return out;
  });
