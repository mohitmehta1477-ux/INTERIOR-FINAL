import { isClosed } from "./crm/types";
import { staleLevel, type StaleLevel } from "./crm/staleness";
import { isFilledString } from "@/lib/checked";

/**
 * Finds leads nobody touched for a day or more and alerts the right people.
 *
 * 1 day idle  → the assigned sales executive is reminded.
 * 2+ days idle → the executive's head (manager, else team head) gets a special
 *                alert naming the executive, plus an in-app notification.
 *
 * Runs at most one alert per lead + level + day (checked against the
 * notifications table), so it is safe to call repeatedly.
 */
export async function runStaleLeadScan(): Promise<{
  scanned: number;
  warned: number;
  escalated: number;
}> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin = supabaseAdmin;
  const { notifyStaff } = await import("./notify.server");

  const { data: leads } = await admin
    .from("leads")
    .select("id, name, status, assigned_to, next_follow_up, created_at, lead_code")
    .is("next_follow_up", null)
    .limit(500);

  const open = (leads ?? []).filter(
    (l) => !isClosed(l.status) && l.assigned_to,
  );
  if (open.length === 0) return { scanned: 0, warned: 0, escalated: 0 };

  const { data: acts } = await admin
    .from("lead_activities")
    .select("lead_id, completed_at")
    .in(
      "lead_id",
      open.map((l) => l.id),
    );
  const lastTouch = new Map<string, string>();
  for (const a of acts ?? []) {
    const prev = lastTouch.get(a.lead_id);
    if (!prev || a.completed_at > prev) lastTouch.set(a.lead_id, a.completed_at);
  }

  type StaleRow = { lead: (typeof open)[number]; level: StaleLevel; days: number };
  const stale: StaleRow[] = open
    .map(
      (l): StaleRow => ({
        lead: l,
        ...staleLevel({
          lead: l,
          lastActivityAt: lastTouch.get(l.id) ?? null,
          closed: false,
        }),
      }),
    )
    .filter((r: StaleRow) => r.level !== "ok");
  if (stale.length === 0) return { scanned: open.length, warned: 0, escalated: 0 };

  // People involved: the executives and their heads.
  const ownerIds = [...new Set(stale.map((r) => r.lead.assigned_to).filter(isFilledString))];

  const { data: owners } = await admin
    .from("profiles")
    .select("id, full_name, email, manager_id, department_id")
    .in("id", ownerIds);
  const ownerById = new Map((owners ?? []).map((p) => [p.id, p]));

  const deptIds = [
    ...new Set((owners ?? []).map((p) => p.department_id).filter(isFilledString)),
  ];
  const deptHead = new Map<string, string>();
  if (deptIds.length) {
    const { data: depts } = await admin
      .from("departments")
      .select("id, head_id")
      .in("id", deptIds);
    for (const d of depts ?? []) if (d.head_id) deptHead.set(d.id, d.head_id);
  }

  const headIds = [
    ...new Set(
      (owners ?? [])
        .map(
          (p) => p.manager_id ?? (p.department_id ? deptHead.get(p.department_id) : null),
        )
        .filter(isFilledString),
    ),
  ];
  const headById = new Map<string, { id: string; full_name: string | null; email: string | null }>();
  if (headIds.length) {
    const { data: heads } = await admin
      .from("profiles")
      .select("id, full_name, email")
      .in("id", headIds);
    for (const h of heads ?? []) headById.set(h.id, h);
  }

  const today = new Date().toISOString().slice(0, 10);
  const { data: sentToday } = await admin
    .from("notifications")
    .select("link, title")
    .gte("created_at", `${today}T00:00:00Z`)
    .limit(2000);
  const alreadySent = new Set(
    (sentToday ?? []).map((n) => `${n.link ?? ""}|${n.title ?? ""}`),
  );

  let warned = 0;
  let escalated = 0;

  for (const { lead, level, days } of stale) {
    const owner = lead.assigned_to ? ownerById.get(lead.assigned_to) : undefined;
    if (!owner) continue;
    const headId =
      owner.manager_id ?? (owner.department_id ? deptHead.get(owner.department_id) : null);
    const head = headId ? headById.get(headId) : null;
    const link = `/leads`;
    const ownerName = owner.full_name || "the assigned executive";
    const label = `${lead.name}${lead.lead_code ? ` (${lead.lead_code})` : ""}`;

    const ownerTitle =
      level === "late"
        ? `Urgent: no update on ${lead.name} for ${days} days`
        : `Reminder: ${lead.name} has no update or follow-up`;

    const notify = async (
      userId: string,
      title: string,
      body: string,
      email: string | null,
      lines: string[],
      key: string,
    ) => {
      const dedupe = `${link}|${title}`;
      if (alreadySent.has(`${dedupe}`)) return false;
      await admin
        .from("notifications")
        .insert({ user_id: userId, title, body, link, is_read: false });
      alreadySent.add(dedupe);
      if (email) await notifyStaff({ to: email, title, lines, idempotencyKey: key });
      return true;
    };

    const ownerSent = await notify(
      owner.id,
      ownerTitle,
      `Please log an activity or set the next follow-up date.`,
      owner.email ?? null,
      [
        `${label} has had no update and no follow-up date for ${days} day${days === 1 ? "" : "s"}.`,
        "Please log a call/visit or set the next follow-up date in the CRM today.",
      ],
      `stale-${lead.id}-${level}-owner-${today}`,
    );
    if (ownerSent) {
      if (level === "late") escalated += 1;
      else warned += 1;
    }

    if (level === "late" && head) {
      await notify(
        head.id,
        `${ownerName}: ${lead.name} idle ${days} days`,
        `${ownerName} has not updated this lead for ${days} days.`,
        head.email ?? null,
        [
          `Special alert: ${ownerName} has not logged any update or follow-up on ${label} for ${days} days.`,
          "The lead is highlighted in red on the lead desk. Please review with your executive.",
        ],
        `stale-${lead.id}-late-head-${today}`,
      );
    }
  }

  return { scanned: open.length, warned, escalated };
}

export type { StaleLevel };
