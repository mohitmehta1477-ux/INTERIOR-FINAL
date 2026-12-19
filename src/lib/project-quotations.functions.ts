import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { itemSchema } from "@/lib/quotation-item-schema";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { DEFAULT_RATE_PER_SQFT, GST_PERCENT } from "@/lib/crm/types";
import { toNumber } from "@/lib/checked";
import { type DbClient } from "@/lib/db-client";
import { paymentScheduleOf, quotationItemsOf, quotationLineAmounts } from "@/lib/json-shapes";

/** The site address the request came in on, for links sent to the customer. */
function originOf() {
  return new URL(getRequest().url).origin;
}

const projectQuoteSchema = z.object({
  projectId: z.string().uuid(),
  quotationId: z.string().uuid().optional(),
  mode: z.enum(["draft", "submit"]).default("submit"),
  gstEnabled: z.boolean().default(true),
  items: z.array(itemSchema).min(1),
  advanceAmount: z.number().min(0),
  notes: z.string().nullable().optional(),
  paymentType: z.enum(["total", "parts"]).optional(),
  partsCount: z.number().min(1).max(20).optional(),
  paymentSchedule: z
    .array(z.object({ stage: z.string().min(1).max(120), amount: z.number().min(0) }))
    .optional(),
});

/** Super admin, or head of the project's department (dept head / team head of that dept). */
async function isProjectHead(
  supabase: { rpc: (fn: "has_role", a: { _user_id: string; _role: "super_admin" }) => PromiseLike<{ data: boolean | null }> },
  admin: DbClient,
  userId: string,
  projectId: string,
) {
  const { data: sa } = await supabase.rpc("has_role", { _user_id: userId, _role: "super_admin" });
  if (sa) return true;
  const { data: project } = await admin.from("projects").select("department_id").eq("id", projectId).maybeSingle();
  if (!project?.department_id) return false;
  const { data: dept } = await admin.from("departments").select("head_id").eq("id", project.department_id).maybeSingle();
  if (dept?.head_id === userId) return true;
  if (dept?.head_id) return false;
  const [{ data: prof }, { data: role }] = await Promise.all([
    admin.from("profiles").select("department_id").eq("id", userId).maybeSingle(),
    admin.from("user_roles").select("role").eq("user_id", userId).eq("role", "team_head").maybeSingle(),
  ]);
  return !!role && prof?.department_id === project.department_id;
}

async function projectHeadIds(admin: DbClient, departmentId: string | null) {
  if (departmentId) {
    const { data: dept } = await admin.from("departments").select("head_id").eq("id", departmentId).maybeSingle();
    if (dept?.head_id) return [dept.head_id];
  }
  const { data } = await admin.from("user_roles").select("user_id").eq("role", "super_admin");
  return ((data ?? []) as { user_id: string }[]).map((r) => r.user_id);
}

async function sendProjectQuotationToCustomer(admin: DbClient, quotationId: string, actorId: string, origin: string) {
  const { sendQuotationEmail } = await import("@/lib/quotations.server");
  const now = new Date().toISOString();
  const { data: q, error } = await admin
    .from("quotations")
    .update({
      status: "sent",
      sent_at: now,
      valid_until: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString().slice(0, 10),
    })
    .eq("id", quotationId)
    .select("id, project_id, lead_id, quote_number, public_token, customer_name, customer_email, items, total_amount, advance_amount, payment_schedule")
    .single();
  if (error) throw new Error(error.message);

  const { recordProjectUpdate } = await import("./project-updates.server");
  if (q.project_id) await recordProjectUpdate(admin, {
    projectId: q.project_id,
    eventType: "extra_quotation_sent",
    title: "Execution quotation sent",
    body: `Quotation ${q.quote_number} is ready for your approval.`,
    amount: toNumber(q.total_amount),
    actorId,
  });
  await admin.from("audit_logs").insert({
    actor_id: actorId,
    entity_type: "lead",
    entity_id: q.lead_id,
    entity_label: q.customer_name,
    action: "project_quotation_sent",
    field_name: "quotation",
    new_value: q.quote_number,
  });

  const link = `${origin}/q/${q.public_token}`;
  let emailed = false;
  if (q.customer_email) {
    try {
      emailed = await sendQuotationEmail({
        to: q.customer_email,
        name: q.customer_name ?? "Customer",
        quoteNumber: q.quote_number,
        total: toNumber(q.total_amount),
        advance: toNumber(q.advance_amount),
        items: quotationLineAmounts(q.items),
        link,
        schedule: q.payment_schedule ?? [],
      });
    } catch {
      emailed = false;
    }
  }
  return { link, emailed, quoteNumber: q.quote_number };
}

/**
 * Execution quotation after handover. Designer saves a draft or submits it;
 * submitted quotes wait for the team head, who can edit and approve — only
 * then it goes to the customer. A head submitting sends it directly.
 */
export const createProjectQuotation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => projectQuoteSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: canManage } = await context.supabase.rpc("can_manage_project", {
      _user: context.userId,
      _project: data.projectId,
    });
    const { makeQuoteNumber, makeToken } = await import("@/lib/quotations.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const head = await isProjectHead(context.supabase, supabaseAdmin, context.userId, data.projectId);
    if (!canManage && !head) throw new Error("You cannot quote work on this project.");

    const { data: project } = await supabaseAdmin
      .from("projects")
      .select("id, name, lead_id, customer_name, customer_email, department_id")
      .eq("id", data.projectId)
      .maybeSingle();
    if (!project) throw new Error("Project not found.");

    const subtotal = data.items.reduce((sum, i) => sum + i.amount, 0);
    const gstAmount = data.gstEnabled ? Math.round((subtotal * GST_PERCENT) / 100) : 0;
    const total = subtotal + gstAmount;
    if (data.advanceAmount > total + 1) throw new Error("Advance cannot exceed the total.");

    const fields = {
      items: data.items,
      total_amount: total,
      subtotal,
      gst_enabled: data.gstEnabled,
      gst_amount: gstAmount,
      tax_percent: data.gstEnabled ? GST_PERCENT : 0,
      advance_amount: data.advanceAmount,
      notes: data.notes ?? null,
      payment_type: data.paymentType ?? "parts",
      parts_count: data.partsCount ?? 1,
      payment_schedule: data.paymentSchedule ?? [],
      purpose: "Execution",
    };
    const status = data.mode === "draft" ? "draft" : head ? "draft" : "pending_head";

    let id: string;
    let quoteNumber: string;
    if (data.quotationId) {
      const { data: existing } = await supabaseAdmin
        .from("quotations")
        .select("id, status, created_by, project_id, quote_number")
        .eq("id", data.quotationId)
        .maybeSingle();
      if (!existing || existing.project_id !== project.id) throw new Error("Quotation not found.");
      if (!["draft", "pending_head"].includes(existing.status))
        throw new Error("Customer ko bheji gayi quotation edit nahi ho sakti.");
      if (existing.status === "pending_head" && !head)
        throw new Error("Head ke paas pending hai — sirf head edit kar sakta hai.");
      if (existing.created_by !== context.userId && !head)
        throw new Error("Ye draft aapka nahi hai.");
      const { error } = await supabaseAdmin
        .from("quotations")
        .update({ ...fields, status, revision_note: null })
        .eq("id", existing.id);
      if (error) throw new Error(error.message);
      id = existing.id;
      quoteNumber = existing.quote_number;
    } else {
      quoteNumber = makeQuoteNumber(project.customer_name ?? "Customer");
      const { data: row, error } = await supabaseAdmin
        .from("quotations")
        .insert({
          ...fields,
          lead_id: project.lead_id,
          project_id: project.id,
          created_by: context.userId,
          quote_number: quoteNumber,
          customer_name: project.customer_name ?? "Customer",
          customer_email: project.customer_email,
          status,
          assigned_department_id: project.department_id,
          public_token: makeToken(),
          version: 1,
          area_sqft: null,
          rate_per_sqft: DEFAULT_RATE_PER_SQFT,
          apons: 0,
          mrp: 0,
          discount_percent: 0,
          discount_amount: 0,
          sent_at: new Date().toISOString(),
        })
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      id = row.id;
    }

    if (data.mode === "draft") return { id, quoteNumber, state: "draft" as const };

    if (head) {
      const r = await sendProjectQuotationToCustomer(supabaseAdmin, id, context.userId, originOf());
      return { id, state: "sent" as const, ...r };
    }

    const heads = await projectHeadIds(supabaseAdmin, project.department_id);
    if (heads.length) {
      await supabaseAdmin.from("notifications").insert(
        heads.map((h) => ({
          user_id: h,
          title: "Execution quotation — approval needed",
          body: `${project.name}: quotation ${quoteNumber} review karke approve karein.`,
          link: `/projects/${project.id}`,
          is_read: false,
        })),
      );
    }
    return { id, quoteNumber, state: "pending_head" as const };
  });

/** Head approves (sends to customer) or returns the execution quotation to draft. */
export const decideProjectQuotation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ quotationId: z.string().uuid(), approve: z.boolean(), note: z.string().max(500).optional() })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: q } = await supabaseAdmin
      .from("quotations")
      .select("id, project_id, status, created_by, quote_number")
      .eq("id", data.quotationId)
      .maybeSingle();
    if (!q?.project_id) throw new Error("Quotation not found.");
    if (q.status !== "pending_head") throw new Error("Ye quotation approval ke liye pending nahi hai.");
    const head = await isProjectHead(context.supabase, supabaseAdmin, context.userId, q.project_id);
    if (!head) throw new Error("Sirf team head approve kar sakta hai.");

    if (!data.approve) {
      await supabaseAdmin
        .from("quotations")
        .update({ status: "draft", revision_note: data.note?.trim() || "Head ne changes maange" })
        .eq("id", q.id);
      if (q.created_by) {
        await supabaseAdmin.from("notifications").insert({
          user_id: q.created_by,
          title: "Execution quotation wapas aayi",
          body: `${q.quote_number}: ${data.note?.trim() || "Head ne changes maange hain."}`,
          link: `/projects/${q.project_id}`,
          is_read: false,
        });
      }
      return { state: "draft" as const };
    }
    const r = await sendProjectQuotationToCustomer(supabaseAdmin, q.id, context.userId, originOf());
    if (q.created_by && q.created_by !== context.userId) {
      await supabaseAdmin.from("notifications").insert({
        user_id: q.created_by,
        title: "Execution quotation approved",
        body: `${q.quote_number} head ne approve karke customer ko bhej di.`,
        link: `/projects/${q.project_id}`, is_read: false,
      });
    }
    return { state: "sent" as const, ...r };
  });

export interface ProjectQuotationRow {
  id: string;
  quote_number: string;
  items: { name: string; amount: number; rate?: number; quantity?: number; unit?: string; description?: string | null }[];
  total_amount: number;
  advance_amount: number;
  status: string;
  customer_remark: string | null;
  revision_note: string | null;
  public_token: string;
  created_at: string;
  created_by: string | null;
  notes: string | null;
  payment_schedule: { stage: string; amount: number }[] | null;
  gst_enabled: boolean;
}

/** Execution quotations of one project; drafts are visible to their author and heads. */
export const listProjectQuotations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ projectId: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: canSee } = await context.supabase.rpc("can_see_project", {
      _user: context.userId,
      _project: data.projectId,
    });
    if (!canSee) return { rows: [] as ProjectQuotationRow[], isHead: false };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const isHead = await isProjectHead(context.supabase, supabaseAdmin, context.userId, data.projectId);
    const { data: rows } = await supabaseAdmin
      .from("quotations")
      .select(
        "id, quote_number, items, total_amount, advance_amount, status, customer_remark, revision_note, public_token, created_at, created_by, notes, payment_schedule, gst_enabled",
      )
      .eq("project_id", data.projectId)
      .order("created_at", { ascending: false });
    const list = (rows ?? [])
      .map((row) => ({
        ...row,
        items: quotationItemsOf(row.items),
        payment_schedule: paymentScheduleOf(row.payment_schedule),
      }))
      .filter(
      (r) => !["draft", "pending_head"].includes(r.status) || isHead || r.created_by === context.userId,
    );
    return { rows: list, isHead };
  });
