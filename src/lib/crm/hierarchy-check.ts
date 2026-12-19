import type { Department, Employee } from "./types";

export type HierarchyIssueKind =
  | "no_head"
  | "head_outside_team"
  | "head_inactive"
  | "head_has_manager"
  | "no_manager"
  | "manager_outside_team"
  | "manager_missing"
  | "manager_inactive"
  | "cycle"
  | "no_team";

export interface HierarchyIssue {
  kind: HierarchyIssueKind;
  /** Person the issue is about, when it is about a person. */
  personId?: string;
  personName?: string;
  message: string;
}

export interface TeamHierarchyReport {
  departmentId: string;
  departmentName: string;
  headId: string | null;
  headName: string | null;
  members: number;
  /** People reachable by walking down from the head, head included. */
  reachable: number;
  orphans: Employee[];
  issues: HierarchyIssue[];
  ok: boolean;
}

export interface HierarchyReport {
  teams: TeamHierarchyReport[];
  /** Active people with no team at all (super admins and customers excluded). */
  unassigned: Employee[];
  issueCount: number;
  ok: boolean;
}

const label = (e: Employee | undefined | null) =>
  e?.full_name || e?.email || "Unknown person";

/**
 * Verifies that every team's reporting tree is rooted at that team's head and
 * that no member is left dangling outside it.
 */
export function checkHierarchy(
  departments: Department[],
  employees: Employee[],
): HierarchyReport {
  const byId = new Map(employees.map((e) => [e.id, e]));
  const teams: TeamHierarchyReport[] = [];

  for (const d of departments) {
    const members = employees.filter((e) => e.department_id === d.id && e.is_active);
    const memberIds = new Set(members.map((m) => m.id));
    const issues: HierarchyIssue[] = [];

    const head = d.head_id ? byId.get(d.head_id) : undefined;
    if (!d.head_id) {
      issues.push({ kind: "no_head", message: `${d.name} has no head appointed.` });
    } else if (!head) {
      issues.push({
        kind: "head_outside_team",
        message: `${d.name}'s head record no longer exists.`,
      });
    } else {
      if (!head.is_active) {
        issues.push({
          kind: "head_inactive",
          personId: head.id,
          personName: label(head),
          message: `${label(head)} is the head of ${d.name} but is inactive.`,
        });
      }
      if (head.department_id !== d.id) {
        issues.push({
          kind: "head_outside_team",
          personId: head.id,
          personName: label(head),
          message: `${label(head)} heads ${d.name} but belongs to another team.`,
        });
      }
      if (head.manager_id && memberIds.has(head.manager_id)) {
        issues.push({
          kind: "head_has_manager",
          personId: head.id,
          personName: label(head),
          message: `${label(head)} should be the root of ${d.name} but reports to ${label(
            byId.get(head.manager_id),
          )} inside the same team.`,
        });
      }
    }

    // Walk down from the head.
    const reachable = new Set<string>();
    if (head && head.department_id === d.id && head.is_active) {
      reachable.add(head.id);
      let grew = true;
      while (grew) {
        grew = false;
        for (const m of members) {
          if (reachable.has(m.id)) continue;
          if (m.manager_id && reachable.has(m.manager_id)) {
            reachable.add(m.id);
            grew = true;
          }
        }
      }
    }

    const orphans = members.filter((m) => !reachable.has(m.id));
    for (const m of orphans) {
      if (head && m.id === head.id) continue;
      const mgrId = m.manager_id;
      if (!mgrId) {
        issues.push({
          kind: "no_manager",
          personId: m.id,
          personName: label(m),
          message: `${label(m)} has no reporting head in ${d.name}.`,
        });
        continue;
      }
      const mgr = byId.get(mgrId);
      if (!mgr) {
        issues.push({
          kind: "manager_missing",
          personId: m.id,
          personName: label(m),
          message: `${label(m)} reports to a person who no longer exists.`,
        });
      } else if (!mgr.is_active) {
        issues.push({
          kind: "manager_inactive",
          personId: m.id,
          personName: label(m),
          message: `${label(m)} reports to ${label(mgr)}, who is inactive.`,
        });
      } else if (mgr.department_id !== d.id) {
        issues.push({
          kind: "manager_outside_team",
          personId: m.id,
          personName: label(m),
          message: `${label(m)} reports to ${label(mgr)} from another team.`,
        });
      } else {
        issues.push({
          kind: "cycle",
          personId: m.id,
          personName: label(m),
          message: `${label(m)} sits in a reporting loop that never reaches the head of ${d.name}.`,
        });
      }
    }

    teams.push({
      departmentId: d.id,
      departmentName: d.name,
      headId: d.head_id,
      headName: head ? label(head) : null,
      members: members.length,
      reachable: reachable.size,
      orphans,
      issues,
      ok: issues.length === 0,
    });
  }

  const unassigned = employees.filter(
    (e) =>
      e.is_active &&
      !e.department_id &&
      !e.roles.includes("super_admin") &&
      !e.roles.includes("customer"),
  );

  const issueCount =
    teams.reduce((sum, t) => sum + t.issues.length, 0) + unassigned.length;

  return { teams, unassigned, issueCount, ok: issueCount === 0 };
}
