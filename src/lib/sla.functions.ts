import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isClosed } from "./crm/types";
import { staleLevel } from "./crm/staleness";
import { recordOf, textOr, textOrNull, toNumber } from "@/lib/checked";

export type SlaKind = "lead" | "quotation" | "approval" | "refund" | "payment" | "project";
export type SlaGroup = "sales" | "finance" | "delivery";

export interface SlaItem {
  id: string;
  kind: SlaKind;
  group: SlaGroup;
  title: string;
  lateHours: number;
  ownerId: string | null;
  ownerName: string;
  teamName: string;
  to: "/leads" | "/quotations" | "/payments" | "/projects";
}

const H = 3_600_000;
const hoursSince = (iso: string | null | undefined, slaHours: number) =>
  iso ? Math.floor((Date.now() - new Date(iso).getTime()) / H) - slaHours : -1;

/** Overdue items across teams, scoped to what the caller leads. */
export const getSlaBoard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { data: roleRows } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", userId);
    const roles = new Set((roleRows ?? []).map((r) => r.role as string));
    const isAdmin = roles.has("super_admin");
    const isSalesHead = roles.has("sales_head");
    const isFinanceHead = roles.has("finance_head") || roles.has("finance_manager");
    const isTeamHead = roles.has("team_head");
    if (!isAdmin && !isSalesHead && !isFinanceHead && !isTeamHead) {
      throw new Error("Only heads and super admin can open the SLA board.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin;

    const [{ data: profiles }, { data: depts }] = await Promise.all([
      admin.from("profiles").select("id, full_name, email, department_id"),
      admin.from("departments").select("id, name"),
    ]);
    const prof = new Map((profiles ?? []).map((p) => [p.id, p]));
    const deptName = new Map<string, string>((depts ?? []).map((d) => [d.id, d.name]));
    const me = prof.get(userId);

    const items: SlaItem[] = [];
    const push = (i: Omit<SlaItem, "ownerName" | "teamName">) => {
      if (i.lateHours <= 0) return;
      const p = i.ownerId ? prof.get(i.ownerId) : null;
      items.push({
        ...i,
        ownerName: p?.full_name || p?.email || "Unassigned",
        teamName: (p?.department_id && deptName.get(p.department_id)) || "No team",
      });
    };
    const today = new Date().toISOString().slice(0, 10);

    // Leads idle 2+ days without a follow-up date.
    const { data: leads } = await admin
      .from("leads")
      .select("id, name, status, assigned_to, next_follow_up, created_at, lead_code")
      .is("next_follow_up", null)
      .limit(1000);
    const openLeads = (leads ?? []).filter((l) => !isClosed(l.status));
    if (openLeads.length) {
      const { data: acts } = await admin
        .from("lead_activities")
        .select("lead_id, completed_at")
        .in("lead_id", openLeads.map((l) => l.id));
      const last = new Map<string, string>();
      for (const a of acts ?? []) {
        if (!last.has(a.lead_id) || a.completed_at > last.get(a.lead_id)!) last.set(a.lead_id, a.completed_at);
      }
      for (const l of openLeads) {
        const s = staleLevel({ lead: l, lastActivityAt: last.get(l.id) ?? null, closed: false });
        if (s.level !== "late") continue;
        push({
          id: l.id, kind: "lead", group: "sales", to: "/leads",
          title: `${l.lead_code ? l.lead_code + " · " : ""}${l.name} — no update`,
          lateHours: (s.days - 1) * 24, ownerId: l.assigned_to,
        });
      }
    }

    // Quotations sent 48h+ ago, never opened.
    const { data: quotes } = await admin
      .from("quotations")
      .select("id, quote_number, customer_name, created_by, sent_at")
      .eq("status", "sent").is("viewed_at", null).limit(500);
    for (const q of quotes ?? []) {
      push({
        id: q.id, kind: "quotation", group: "sales", to: "/quotations",
        title: `${q.quote_number} · ${q.customer_name} — not viewed`,
        lateHours: hoursSince(q.sent_at, 48), ownerId: q.created_by,
      });
    }

    // Discount approvals pending 24h+.
    const { data: discounts } = await admin
      .from("discount_approvals")
      .select("id, requested_percent, approver_id, created_at")
      .eq("status", "pending").limit(500);
    for (const d of discounts ?? []) {
      push({
        id: d.id, kind: "approval", group: "sales", to: "/leads",
        title: `Discount ${d.requested_percent}% awaiting decision`,
        lateHours: hoursSince(d.created_at, 24), ownerId: d.approver_id,
      });
    }

    // Refund requests pending 24h+.
    const { data: refunds } = await admin
      .from("refund_requests")
      .select("id, amount, created_at")
      .eq("status", "pending").limit(500);
    for (const r of refunds ?? []) {
      push({
        id: r.id, kind: "refund", group: "finance", to: "/payments",
        title: `Refund ₹${toNumber(r.amount).toLocaleString("en-IN")} awaiting approval`,
        lateHours: hoursSince(r.created_at, 24), ownerId: null,
      });
    }

    // Project milestones past due date, unpaid.
    const { data: pays } = await admin
      .from("project_payments")
      .select("id, stage, amount, due_date, status, project_id, projects(name, owner_id)")
      .lt("due_date", today).neq("status", "paid").limit(500);
    for (const p of pays ?? []) {
      push({
        id: p.project_id, kind: "payment", group: "finance", to: "/payments",
        title: `${textOr(recordOf(p.projects)["name"], "Project")} · ${p.stage} ₹${toNumber(p.amount).toLocaleString("en-IN")} overdue`,
        lateHours: hoursSince(`${p.due_date}T23:59:59Z`, 0), ownerId: textOrNull(recordOf(p.projects)["owner_id"]),
      });
    }

    // Projects past end date and not completed.
    const { data: projects } = await admin
      .from("projects")
      .select("id, name, owner_id, end_date, status")
      .lt("end_date", today).limit(500);
    for (const p of projects ?? []) {
      if (["completed", "cancelled", "closed"].includes(p.status)) continue;
      push({
        id: p.id, kind: "project", group: "delivery", to: "/projects",
        title: `${p.name} — past end date`,
        lateHours: hoursSince(`${p.end_date}T23:59:59Z`, 0), ownerId: p.owner_id,
      });
    }

    const visible = items.filter((i) => {
      if (isAdmin) return true;
      if (isSalesHead && i.group === "sales") return true;
      if (isFinanceHead && (i.group === "finance" || i.kind === "approval")) return true;
      if (isTeamHead && me?.department_id && i.ownerId &&
          prof.get(i.ownerId)?.department_id === me.department_id) return true;
      return false;
    });
    visible.sort((a, b) => b.lateHours - a.lateHours);
    return { items: visible };
  });
