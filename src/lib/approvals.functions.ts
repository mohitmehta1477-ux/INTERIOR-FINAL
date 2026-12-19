import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { firstOf, isFilledString, toNumber } from "@/lib/checked";

export type ApprovalItem = {
  id: string;
  kind: "site_visit" | "discount" | "gst" | "exec_quote";
  token?: string;
  title: string;
  detail: string;
  requester: string;
  created_at: string;
  link: string;
  projectId?: string;
};

/** Every pending approval waiting on the signed-in head (Super Admin sees all). */
export const listMyApprovals = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const me = context.userId;
    const { data: sa } = await supabaseAdmin.rpc("has_role", { _user_id: me, _role: "super_admin" });
    const isSA = !!sa;

    // Site visits: approver = me, or project dept head = me (covers head changes), or Super Admin.
    const { data: depts } = await supabaseAdmin.from("departments").select("id").eq("head_id", me);
    const myDepts = (depts ?? []).map((d) => d.id);
    const { data: visits } = await supabaseAdmin
      .from("site_visit_requests")
      .select("id, project_id, requested_by, visit_date, purpose, approver_id, created_at, projects(name, department_id)")
      .eq("status", "pending")
      .order("created_at", { ascending: false });
    const myVisits = (visits ?? []).filter((v) =>
      isSA || v.approver_id === me || myDepts.includes(firstOf(v.projects)?.department_id ?? ""),
    );

    let dq = supabaseAdmin
      .from("discount_approvals")
      .select("id, kind, requested_percent, requested_by, approver_id, created_at, lead_id, leads(name)")
      .eq("status", "pending")
      .order("created_at", { ascending: false });
    if (!isSA) dq = dq.eq("approver_id", me);
    const { data: discounts } = await dq;

    const { data: eq } = await supabaseAdmin
      .from("quotations")
      .select("id, quote_number, total_amount, gst_enabled, public_token, created_by, created_at, project_id, projects(name, department_id)")
      .eq("status", "pending_head")
      .not("project_id", "is", null)
      .order("created_at", { ascending: false });
    const myQuotes = (eq ?? []).filter((q) =>
      isSA || myDepts.includes(firstOf(q.projects)?.department_id ?? ""),
    );

    const ids = [
      ...myQuotes.map((q) => q.created_by),
      ...new Set([...myVisits.map((v) => v.requested_by), ...(discounts ?? []).map((d) => d.requested_by)]),
    ].filter(isFilledString);
    const { data: profs } = ids.length
      ? await supabaseAdmin.from("profiles").select("id, full_name").in("id", ids)
      : { data: [] as { id: string; full_name: string | null }[] };
    const names = new Map((profs ?? []).map((p) => [p.id, p.full_name ?? "Team"]));

    const items: ApprovalItem[] = [
      ...myVisits.map((v) => ({
        id: v.id,
        kind: "site_visit" as const,
        title: `Site visit — ${firstOf(v.projects)?.name ?? "Project"}`,
        detail: `${new Date(v.visit_date).toLocaleDateString("en-IN")} · ${v.purpose ?? ""}`,
        requester: names.get(v.requested_by) ?? "Team",
        created_at: v.created_at,
        link: `/projects/${v.project_id}`,
        projectId: v.project_id,
      })),
      ...myQuotes.map((q) => ({
        id: q.id,
        kind: "exec_quote" as const,
        title: `Execution quotation ${q.quote_number} — ${firstOf(q.projects)?.name ?? "Project"}`,
        detail: `₹${new Intl.NumberFormat("en-IN").format(toNumber(q.total_amount) || 0)}${q.gst_enabled ? " · GST on" : " · GST OFF (designer request)"}`,
        requester: names.get(q.created_by ?? "") ?? "Team",
        created_at: q.created_at,
        link: `/projects/${q.project_id}`,
        projectId: q.project_id,
        token: q.public_token,
      })),
      ...(discounts ?? []).map((d) => ({
        id: d.id,
        kind: d.kind === "gst_waiver" || d.kind === "gst" ? ("gst" as const) : ("discount" as const),
        title:
          d.kind === "gst_waiver" || d.kind === "gst"
            ? `Remove GST — ${firstOf(d.leads)?.name ?? "Quotation"}`
            : `Discount ${toNumber(d.requested_percent)}% — ${firstOf(d.leads)?.name ?? "Quotation"}`,
        detail: "Quotation approval",
        requester: names.get(d.requested_by) ?? "Team",
        created_at: d.created_at,
        link: "/quotations",
      })),
    ].toSorted((a, b) => b.created_at.localeCompare(a.created_at));
    return items;
  });
