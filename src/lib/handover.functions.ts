import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const BUCKET = "project-files";
const projectSchema = z.object({ projectId: z.string().uuid() });

export interface HandoverRow {
  id: string;
  kind: string;
  note: string | null;
  file_name: string;
  status: string;
  customer_note: string | null;
  decided_at: string | null;
  execution_assigned_at: string | null;
  created_at: string;
  fileUrl: string | null;
}

export const listHandovers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => projectSchema.parse(i))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("project_handovers")
      .select("id, kind, note, file_name, file_path, status, customer_note, decided_at, execution_assigned_at, created_at")
      .eq("project_id", data.projectId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const out: HandoverRow[] = [];
    for (const r of rows ?? []) {
      const { data: s } = await supabaseAdmin.storage.from(BUCKET).createSignedUrl(r.file_path, 3600);
      const { file_path: _p, ...rest } = r;
      out.push({ ...rest, fileUrl: s?.signedUrl ?? null });
    }
    return out;
  });

/** Designer / head sends the full project document to the customer for approval. */
export const requestHandover = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    projectSchema
      .extend({
        note: z.string().trim().max(1000).optional(),
        file: z.object({
          name: z.string().min(1).max(200),
          type: z.string().max(120),
          dataBase64: z.string().min(1).max(30_000_000),
        }),
      })
      .parse(i),
  )
  .handler(async ({ data, context }) => {
    const { data: ok } = await context.supabase.rpc("can_manage_project", {
      _user: context.userId,
      _project: data.projectId,
    });
    if (!ok) throw new Error("Aap is project ka handover nahi bhej sakte.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin;
    const { data: project } = await admin
      .from("projects")
      .select("id, name, customer_user_id, customer_email, customer_name, parent_project_id, owner_id, department_id")
      .eq("id", data.projectId)
      .maybeSingle();
    if (!project) throw new Error("Project nahi mila.");
    const isFinal = Boolean(project.parent_project_id);
    if (isFinal) {
      const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "super_admin" });
      const { data: department } = await admin.from("departments").select("head_id").eq("id", project.department_id ?? "").maybeSingle();
      if (!isAdmin && project.owner_id !== context.userId && department?.head_id !== context.userId) throw new Error("Only the execution owner or Head may send final handover.");
      const { error: readyError } = await admin.rpc("assert_execution_ready", { _project: project.id });
      if (readyError) throw new Error(readyError.message);
    }
    if (!project.customer_user_id) throw new Error("Customer portal account is required before handover.");
    const bytes = Uint8Array.from(atob(data.file.dataBase64), (c) => c.charCodeAt(0));
    if (!bytes.length || bytes.length > 20 * 1024 * 1024) throw new Error("Attach a document up to 20 MB.");

    const { data: pending } = await admin
      .from("project_handovers")
      .select("id, status")
      .eq("project_id", data.projectId)
      .in("status", ["pending", "approved_closed", "approved_execution"])
      .limit(1);
    const existing = pending?.[0];
    if (existing) {
      throw new Error(
        existing.status === "pending"
          ? "Handover pehle se customer ke paas pending hai."
          : "Is project ka handover already approve ho chuka hai.",
      );
    }

    const safe = data.file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${data.projectId}/handover/${crypto.randomUUID()}-${safe}`;
    const { error: upErr } = await admin.storage
      .from(BUCKET)
      .upload(path, bytes, { contentType: data.file.type || "application/octet-stream" });
    if (upErr) throw new Error(`File upload failed: ${upErr.message}`);

    const { error } = await admin.from("project_handovers").insert({
      project_id: data.projectId,
      requested_by: context.userId,
      kind: isFinal ? "execution_final" : "design",
      note: data.note || null,
      file_path: path,
      file_name: data.file.name,
    });
    if (error) {
      await admin.storage.from(BUCKET).remove([path]);
      throw new Error(error.message);
    }

    if (project.customer_user_id) {
      await admin.from("notifications").insert({
        user_id: project.customer_user_id,
        is_read: false,
        title: isFinal ? "Final site handover — approval needed" : "Project handover — approval needed",
        body: `${project.name}: complete project documents ready hain. Portal par dekh kar approve karein.`,
        link: "/portal",
      });
    }
    await admin.from("project_updates").insert({
      project_id: data.projectId,
      event_type: "handover_requested",
      title: "Project handover sent for customer approval",
      body: data.note || `Document: ${data.file.name}`,
      actor_id: context.userId,
      email_sent: false,
      is_internal: false,
    });

    let emailed = false;
    if (project.customer_email) {
      try {
        const { deliverEmail } = await import("./email.server");
        const origin = process.env["PUBLIC_SITE_URL"] || "https://crm.interiorhomeexpert.com";
        emailed = await deliverEmail({
          to: project.customer_email,
          subject: `${isFinal ? "Final site handover" : "Project handover"} ready — ${project.name}`,
          html: `<div style="padding:16px 20px;font-size:14px;color:#222;line-height:1.6">
            <p>Dear ${project.customer_name ?? "Customer"},</p>
            <p>Your complete project documents for <b>${project.name}</b> are ready for handover.</p>
            ${data.note ? `<p style="background:#f4f6fb;padding:10px;border-radius:6px">${data.note.replace(/</g, "&lt;")}</p>` : ""}
            <p>${isFinal ? "Please review the final site documents in your portal. Approve and close the project, or request changes with a note." : "Please log in to your portal to review the documents and approve the handover. You can either close the project or ask us for an execution (construction) quotation."}</p>
            <p><a href="${origin}/portal" style="background:#1d4ed8;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Open my portal</a></p>
          </div>`,
          idempotencyKey: `handover-${path}`,
        });
      } catch (e) {
        console.error("handover email failed", e);
      }
    }
    return { ok: true, emailed };
  });

/** Customer decides: approve & close, or approve & ask execution quotation. */
export const decideHandover = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) =>
    z
      .object({
        handoverId: z.string().uuid(),
        decision: z.enum(["close", "execution", "reject"]),
        note: z.string().trim().max(1000).optional(),
      })
      .parse(i),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin;
    const { data: h } = await admin
      .from("project_handovers")
      .select("id, project_id, kind, status, requested_by")
      .eq("id", data.handoverId)
      .maybeSingle();
    if (!h || h.status !== "pending") throw new Error("Ye handover ab pending nahi hai.");
    const { data: project } = await admin
      .from("projects")
      .select("id, name, customer_user_id, owner_id, department_id, parent_project_id, customer_email, customer_name")
      .eq("id", h.project_id)
      .maybeSingle();
    if (project?.customer_user_id !== context.userId) {
      throw new Error("Sirf project ka customer handover approve kar sakta hai.");
    }

    if (h.kind === "execution_final" || project.parent_project_id) {
      if (data.decision === "execution") throw new Error("Execution final handover only supports closing or changes.");
      const { error: decisionError } = await context.supabase.rpc("decide_final_execution_handover", { _handover: h.id, _approve: data.decision === "close", _note: data.note || "" });
      if (decisionError) throw new Error(decisionError.message);
      if (data.decision === "close" && project.customer_email) {
        const { sendExecutionClosureEmail } = await import("./execution-closure.server");
        await sendExecutionClosureEmail(admin, { ...project, customer_email: project.customer_email }, h.id);
      }
      return { ok: true };
    }
    if (data.decision === "reject") throw new Error("Changes are available for final execution handover.");

    const status = data.decision === "close" ? "approved_closed" : "approved_execution";
    await admin
      .from("project_handovers")
      .update({ status, customer_note: data.note || null, decided_at: new Date().toISOString() })
      .eq("id", h.id);
    if (data.decision === "close") {
      await admin.from("projects").update({ status: "completed" }).eq("id", h.project_id);
    }

    await admin.from("project_updates").insert({
      project_id: h.project_id,
      event_type: "handover_decided",
      title:
        data.decision === "close"
          ? "Handover approved — project closed"
          : "Handover approved — execution quotation requested",
      body: data.note || null,
      actor_id: context.userId,
      email_sent: false,
      is_internal: false,
    });

    // Designer, owner and team head all get to know.
    const people = new Set<string>([h.requested_by]);
    if (project.owner_id) people.add(project.owner_id);
    if (project.department_id) {
      const { data: d } = await admin
        .from("departments")
        .select("head_id")
        .eq("id", project.department_id)
        .maybeSingle();
      if (d?.head_id) people.add(d.head_id);
    }
    await admin.from("notifications").insert(
      [...people].map((user_id) => ({
        user_id,
        is_read: false,
        title:
          data.decision === "close"
            ? "Customer approved handover — project closed"
            : "Customer wants execution quotation",
        body:
          data.decision === "close"
            ? `${project.name}: handover approve, project complete.`
            : `${project.name}: handover approve. Ab execution quotation banayein (Handover tab).`,
        link: `/projects/${h.project_id}`,
      })),
    );
    return { ok: true };
  });
