import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { buildPortalTeam, type PortalTeamInvolvement } from "@/lib/crm/portal-team";
import { toNumber } from "@/lib/checked";

const schema = z.object({ projectId: z.string().uuid() });

export interface PortalQuotation {
  id: string;
  quote_number: string;
  status: string;
  total_amount: number;
  created_at: string;
  public_token: string;
}

export interface PortalReceipt {
  receipt_no: string;
  issued_at: string;
  amount: number;
  purpose: string;
  public_token: string | null;
}

/**
 * Customer portal extras for one project: the full quotation history and every
 * issued receipt. Only the customer attached to the project (or staff who can
 * manage it) may read this.
 */
export const getPortalExtras = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => schema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: project } = await supabaseAdmin
      .from("projects")
      .select("id, lead_id, quotation_id, customer_user_id, parent_project_id, owner_id, department_id")
      .eq("id", data.projectId)
      .maybeSingle();
    if (!project) throw new Error("Project not found.");

    if (project.customer_user_id !== context.userId) {
      const { data: canManage } = await context.supabase.rpc("can_see_project", {
        _user: context.userId,
        _project: data.projectId,
      });
      if (!canManage) throw new Error("You cannot view this project.");
    }
    const { data: moneyAllowed } = await context.supabase.rpc("can_read_project_money", {
      _user: context.userId, _project: project.id,
    });
    if (!moneyAllowed) throw new Error("Financial portal details are not available for your role.");

    const { data: rawQuotes, error: quoteError } = await supabaseAdmin
      .from("quotations")
      .select("id, quote_number, status, total_amount, created_at, public_token, superseded_at")
      .or(`project_id.eq.${project.id}${project.quotation_id ? `,id.eq.${project.quotation_id}` : ""}`)
      .order("created_at", { ascending: false });
    if (quoteError) throw new Error("Your quotations could not be loaded. Please try again.");
    // Customers only see the current, actually-shared quotation — no drafts,
    // held copies or superseded revisions.
    const HIDDEN = ["draft", "superseded", "revised", "cancelled"];
    const quotationRows = (rawQuotes ?? []).filter(
      (q) => q.status === "paid" && !HIDDEN.includes(q.status),
    );

    // Execution retains its originating design team's professional contacts,
    // even before a Construction Head is configured. Never include sibling projects.
    const teamProjects = [project];
    if (project.parent_project_id) {
      const { data: parent, error } = await supabaseAdmin.from("projects")
        .select("id, lead_id, quotation_id, customer_user_id, parent_project_id, owner_id, department_id")
        .eq("id", project.parent_project_id)
        .eq("customer_user_id", project.customer_user_id ?? "")
        .eq("lead_id", project.lead_id).maybeSingle();
      if (error) throw new Error("Your project team could not be loaded.");
      if (parent) teamProjects.push(parent);
    }
    const projectIds = teamProjects.map((p) => p.id);
    const departmentIds = [...new Set(teamProjects.flatMap((p) => p.department_id ? [p.department_id] : []))];
    const [members, handovers, lead, departments] = await Promise.all([
      supabaseAdmin.from("project_members").select("project_id, user_id, role_note").in("project_id", projectIds),
      supabaseAdmin.from("project_handovers").select("project_id, requested_by, kind").in("project_id", projectIds),
      supabaseAdmin.from("leads").select("assigned_to").eq("id", project.lead_id).maybeSingle(),
      departmentIds.length
        ? supabaseAdmin.from("departments").select("id, name, head_id").in("id", departmentIds)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (members.error || handovers.error || lead.error || departments.error) {
      throw new Error("Your project team could not be loaded. Please try again.");
    }
    const involvement: PortalTeamInvolvement[] = [];
    if (lead.data?.assigned_to) involvement.push({ userId: lead.data.assigned_to, role: "Sales person" });
    for (const teamProject of teamProjects) {
      const isParent = teamProject.id !== project.id;
      if (teamProject.owner_id) involvement.push({ userId: teamProject.owner_id, role: isParent ? "Design project lead" : "Project lead" });
      const department = departments.data?.find((d) => d.id === teamProject.department_id);
      if (department?.head_id) involvement.push({ userId: department.head_id, role: `${department.name} Head` });
      for (const member of members.data ?? []) {
        if (member.project_id === teamProject.id) involvement.push({ userId: member.user_id, role: member.role_note || (isParent ? "Design team member" : "Team member") });
      }
      for (const handover of handovers.data ?? []) {
        if (handover.project_id === teamProject.id) involvement.push({ userId: handover.requested_by, role: handover.kind === "execution_final" ? "Final handover by" : "Design handover by" });
      }
    }
    const ids = [...new Set(involvement.map((p) => p.userId))];
    let team: { name: string; role: string; phone: string | null }[] = [];
    if (ids.length) {
      const { data: contacts, error } = await supabaseAdmin.from("profiles")
        .select("id, full_name, designation, phone").in("id", ids);
      if (error) throw new Error("Your project contacts could not be loaded.");
      team = buildPortalTeam(involvement, contacts ?? []);
    }

    const { data: requestRows } = await supabaseAdmin
      .from("payment_requests")
      .select("id, amount, purpose, public_token")
      .eq("project_id", project.id);

    const requests = (requestRows ?? []) as {
      id: string;
      amount: number;
      purpose: string;
      public_token: string | null;
    }[];

    let receipts: PortalReceipt[] = [];
    if (requests.length > 0) {
      const { data: receiptRows } = await supabaseAdmin
        .from("receipts")
        .select("receipt_no, issued_at, payment_request_id")
        .in(
          "payment_request_id",
          requests.map((r) => r.id),
        )
        .order("issued_at", { ascending: false });

      receipts = (receiptRows ?? []).map((row) => {
        const req = requests.find((r) => r.id === row.payment_request_id);
        return {
          receipt_no: row.receipt_no,
          issued_at: row.issued_at,
          amount: toNumber(req?.amount ?? 0),
          purpose: req?.purpose ?? "advance",
          public_token: req?.public_token ?? null,
        };
      });
    }

    return {
      quotations: quotationRows,
      receipts,
      team,
    };
  });
