import { makePassword, sendCustomerCredentialsEmail } from "./quotations.server";
import { recordProjectUpdate } from "./project-updates.server";
import { recordOf, toNumber, toText } from "@/lib/checked";
import { type DbClient } from "@/lib/db-client";

type Admin = DbClient;

/**
 * Turns an approved quotation into a live project once the finance team has
 * confirmed the money actually arrived (online screenshot or cash).
 * Creates the customer's portal login and the project record.
 */
export async function finalizePaidQuotation(
  supabaseAdmin: Admin,
  opts: { quotationId: string; reference: string; origin: string; notes?: string | null },
) {
  const { data: q } = await supabaseAdmin
    .from("quotations")
    .select(
      "id, lead_id, project_id, quote_number, customer_name, customer_email, items, total_amount, advance_amount, status, assigned_department_id, payment_schedule, purpose",
    )
    .eq("id", opts.quotationId)
    .maybeSingle();
  if (!q) throw new Error("Quotation not found.");
  if (q.purpose === "Execution") {
    const { data: result, error } = await supabaseAdmin.rpc("finalize_execution_payment", {
      _quotation: q.id, _reference: opts.reference,
    });
    if (error) throw new Error(error.message);
    const outcome = recordOf(result);
    if (!outcome["projectId"]) throw new Error("Execution project could not be finalized.");
    return { alreadyPaid: Boolean(outcome["alreadyPaid"]), projectId: toText(outcome["projectId"]) };
  }
  if (q.status === "paid") {
    const { data: paidProject, error } = await supabaseAdmin
      .from("projects")
      .select("id")
      .eq("quotation_id", q.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (q.purpose === "Execution" && !paidProject) {
      throw new Error("Execution payment needs project recovery. Please contact Super Admin.");
    }
    return { alreadyPaid: true as const, projectId: paidProject?.id ?? q.project_id ?? null };
  }

  const now = new Date().toISOString();

  // Extra quotation raised from inside a live project: the money is added to
  // that same project instead of starting a new one.
  if (q.project_id) {
    const paidProjectId = q.project_id;
    if (q.purpose !== "Execution") await supabaseAdmin
      .from("quotations")
      .update({ status: "paid", paid_at: now, payment_reference: opts.reference })
      .eq("id", q.id);

    const { data: project } = await supabaseAdmin
      .from("projects")
      .select("id, name, services, total_amount, advance_paid")
      .eq("id", q.project_id)
      .maybeSingle();
    if (!project) throw new Error("The original project could not be found.");

    {
      const services = [
        ...(Array.isArray(project.services) ? project.services : []),
        ...(Array.isArray(q.items) ? q.items : []),
      ];
      await supabaseAdmin
        .from("projects")
        .update({
          services,
          total_amount: toNumber(project.total_amount ?? 0) + toNumber(q.total_amount ?? 0),
          advance_paid: toNumber(project.advance_paid ?? 0) + toNumber(q.advance_amount ?? 0),
        })
        .eq("id", project.id);

      await createStagesFromQuotation(project.id, q);

      // Execution quotation paid after customer approved handover → construction head.
      try {
        const { assignExecutionToConstruction } = await import("./handover-flow.server");
        await assignExecutionToConstruction(supabaseAdmin, project.id, project.name);
      } catch (e) {
        console.error("construction assignment failed", e);
      }

      await recordProjectUpdate(supabaseAdmin, {
        projectId: project.id,
        eventType: "extra_quotation_paid",
        title: "Additional work confirmed",
        body: `Advance for quotation ${q.quote_number} is confirmed${opts.notes ? ` (${opts.notes})` : ""}. The additional work is now part of your project.`,
        amount: toNumber(q.advance_amount ?? 0),
      });
    }

    await supabaseAdmin.from("audit_logs").insert({
      actor_id: null,
      entity_type: "lead",
      entity_id: q.lead_id,
      entity_label: q.customer_name,
      action: "extra_quotation_paid",
      field_name: "payment",
      old_value: q.quote_number,
      new_value: opts.reference,
    });

    return { alreadyPaid: false as const, projectId: paidProjectId };
  }

  await supabaseAdmin
    .from("quotations")
    .update({ status: "paid", paid_at: now, payment_reference: opts.reference })
    .eq("id", q.id);




  await supabaseAdmin
    .from("leads")
    .update({ status: "qualified", closed_at: now })
    .eq("id", q.lead_id);

  // Customer portal login
  let customerUserId: string | null = null;
  let password: string | null = null;
  if (q.customer_email) {
    const { data: existing } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .eq("email", q.customer_email)
      .maybeSingle();
    let justCreated = false;
    if (existing) {
      customerUserId = existing.id;
      // Customer-only accounts (e.g. created by an earlier attempt) get a fresh
      // password so the welcome email always carries working login details.
      // Staff accounts are never touched.
      const { data: roles } = await supabaseAdmin
        .from("user_roles")
        .select("role")
        .eq("user_id", existing.id);
      const isStaff = (roles ?? []).some((r: { role: string }) => r.role !== "customer");
      if (!isStaff) {
        const fresh = makePassword();
        const { error: pwErr } = await supabaseAdmin.auth.admin.updateUserById(existing.id, {
          password: fresh,
        });
        if (!pwErr) password = fresh;
        else console.error("[finance] password reset failed:", pwErr.message);
      }
    } else {
      password = makePassword();
      const { data: created } = await supabaseAdmin.auth.admin.createUser({
        email: q.customer_email,
        password,
        email_confirm: true,
        user_metadata: { full_name: q.customer_name },
      });
      customerUserId = created?.user?.id ?? null;
      justCreated = customerUserId !== null;
    }
    if (customerUserId) {
      await supabaseAdmin
        .from("user_roles")
        .upsert(
          { user_id: customerUserId, role: "customer" },
          { onConflict: "user_id,role" },
        );
      // A signup trigger grants staff roles by default — a portal customer must
      // never keep them, otherwise they can reach the internal CRM.
      if (justCreated) {
        await supabaseAdmin
          .from("user_roles")
          .delete()
          .eq("user_id", customerUserId)
          .neq("role", "customer");
      }
    }
  }

  // Every new project starts with the design team head — he then hands it
  // over further to whichever team should do the work next.
  const { data: designDept } = await supabaseAdmin
    .from("departments")
    .select("id, head_id")
    .ilike("name", "design%")
    .limit(1)
    .maybeSingle();
  // Fallback: if the Design team has no head set, pick a team_head in Design.
  if (designDept && !designDept.head_id) {
    const { data: roleRows } = await supabaseAdmin
      .from("user_roles")
      .select("user_id")
      .eq("role", "team_head");
    const ids = (roleRows ?? []).map((r: { user_id: string }) => r.user_id);
    const { data: heads } = ids.length
      ? await supabaseAdmin
          .from("profiles")
          .select("id")
          .eq("department_id", designDept.id)
          .eq("is_active", true)
          .in("id", ids)
          .limit(1)
      : { data: [] as { id: string }[] };
    const fallback = heads?.[0]?.id ?? null;
    if (fallback) {
      designDept.head_id = fallback;
      await supabaseAdmin.from("departments").update({ head_id: fallback }).eq("id", designDept.id);
    }
  }

  const { data: project, error: projectError } = await supabaseAdmin
    .from("projects")
    .insert({
      lead_id: q.lead_id,
      quotation_id: q.id,
      name: `${q.customer_name} — ${q.quote_number}`,
      customer_name: q.customer_name,
      customer_email: q.customer_email,
      customer_user_id: customerUserId,
      department_id: designDept?.id ?? q.assigned_department_id,
      owner_id: designDept?.head_id ?? null,
      services: q.items ?? [],
      total_amount: q.total_amount ?? 0,
      advance_paid: q.advance_amount ?? 0,
      notify_customer: true,
      status: "in_progress",
      start_date: now.slice(0, 10),
    })
    .select("id, name")
    .single();
  if (projectError) console.error("[finance] project create failed:", projectError.message);

  if (project) {
    await supabaseAdmin.from("project_assignments").insert({
      project_id: project.id,
      from_department_id: null,
      from_owner_id: null,
      to_department_id: designDept?.id ?? null,
      to_owner_id: designDept?.head_id ?? null,
      note: "Auto-assigned to the design head when the advance was confirmed.",
      actor_id: null,
    });
    let headName = "design head";
    if (designDept?.head_id) {
      const { data: h } = await supabaseAdmin
        .from("profiles")
        .select("full_name")
        .eq("id", designDept.head_id)
        .maybeSingle();
      headName = h?.full_name || headName;
    }
    await supabaseAdmin.from("project_updates").insert({
      project_id: project.id,
      event_type: "assigned",
      title: `Assigned to ${headName}`,
      body: "Auto-assigned to the design head when the payment was confirmed.",
      actor_id: null,
      email_sent: false,
      is_internal: true,
    });
  }

  if (project) {
    await createStagesFromQuotation(project.id, q);
    // Tasks are created manually by the design team from the standard task list.

    await recordProjectUpdate(supabaseAdmin, {
      projectId: project.id,
      eventType: "project_started",
      title: "Payment confirmed — project started",
      body: `Our finance team confirmed your payment${opts.notes ? ` (${opts.notes})` : ""}. Work on ${project.name} has started.`,
      amount: toNumber(q.advance_amount ?? 0),
    });
  }

  await supabaseAdmin.from("audit_logs").insert({
    actor_id: null,
    entity_type: "lead",
    entity_id: q.lead_id,
    entity_label: q.customer_name,
    action: "advance_confirmed",
    field_name: "payment",
    old_value: q.quote_number,
    new_value: opts.reference,
  });

  if (q.customer_email && project) {
    try {
      await sendCustomerCredentialsEmail({
        to: q.customer_email,
        name: q.customer_name,
        password,
        projectName: project.name,
        portalUrl: `${opts.origin}/portal`,
      });
    } catch {
      /* email must never break the flow */
    }
    // Welcome kit: timeline, point of contact and the documents we need.
    const { sendWelcomeKit } = await import("./welcome-kit.server");
    await sendWelcomeKit({ leadId: q.lead_id, quoteNumber: q.quote_number });
  }

  return { alreadyPaid: false as const, projectId: project?.id ?? null };
}

/**
 * Copies the quotation's payment terms into the project as pending stages.
 * The first part (advance) is already paid, so only later parts are created.
 * If the advance covered the full amount, no stages are created.
 */
async function createStagesFromQuotation(
  projectId: string,
  q: { payment_schedule?: unknown; total_amount?: unknown; advance_amount?: unknown },
) {
  const total = Number(q.total_amount ?? 0);
  const advance = Number(q.advance_amount ?? 0);
  if (total > 0 && advance >= total - 0.5) return;
  const schedule = Array.isArray(q.payment_schedule) ? q.payment_schedule : [];
  const rest = schedule
    .slice(1)
    .filter(
      (s: unknown): s is { stage: string; amount: number } =>
        !!s && typeof s === "object" && "stage" in s && "amount" in s,
    )
    .filter((s) => toNumber(s.amount) > 0);
  if (rest.length === 0) return;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.from("project_payments").insert(
    rest.map((s) => ({
      project_id: projectId,
      stage: toText(s.stage),
      amount: toNumber(s.amount) || 0,
      due_date: null,
      notes: "Auto-created from quotation payment terms",
      created_by: null,
      status: "pending",
    })),
  );
  if (error) throw new Error(`Payment stages could not be created: ${error.message}`);
}
