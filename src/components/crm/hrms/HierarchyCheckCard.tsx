import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { checkHierarchy } from "@/lib/crm/hierarchy-check";
import type { Department, Employee } from "@/lib/crm/types";
import { card } from "./shared";

/**
 * Consistency check: every team must have a head, and every active member must
 * be reachable by walking down from that head. Anything else is listed here.
 */
export function HierarchyCheckCard({
  departments,
  employees,
}: {
  departments: Department[];
  employees: Employee[];
}) {
  const report = checkHierarchy(departments, employees);

  return (
    <section className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-section">Hierarchy check</h2>
          <p className="text-muted-foreground mt-1 text-sm">
            Verifies each team starts at its head and no one is left outside the tree.
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ${
            report.ok
              ? "bg-primary/12 text-primary"
              : "bg-destructive/12 text-destructive"
          }`}
        >
          {report.ok ? (
            <CheckCircle2 className="size-3.5" />
          ) : (
            <AlertTriangle className="size-3.5" />
          )}
          {report.ok
            ? "All teams consistent"
            : `${report.issueCount} ${report.issueCount === 1 ? "issue" : "issues"}`}
        </span>
      </div>

      <div className="mt-5 space-y-3">
        {report.teams.map((t) => (
          <div key={t.departmentId} className="hairline rounded-lg border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">
                {t.departmentName}
                <span className="text-muted-foreground ml-2 text-xs">
                  root: {t.headName ?? "no head appointed"}
                </span>
              </p>
              <p className="text-muted-foreground text-xs">
                {t.reachable}/{t.members} reachable from head
              </p>
            </div>
            {t.ok ? (
              <p className="text-muted-foreground mt-2 text-xs">
                Rooted at the head — no orphan records.
              </p>
            ) : (
              <ul className="text-destructive mt-2 space-y-1 text-xs">
                {t.issues.map((i, idx) => (
                  <li key={`${i.kind}-${i.personId ?? idx}`}>• {i.message}</li>
                ))}
              </ul>
            )}
          </div>
        ))}

        {report.unassigned.length > 0 && (
          <div className="hairline rounded-lg border p-4">
            <p className="font-medium">Outside every team ({report.unassigned.length})</p>
            <ul className="text-destructive mt-2 space-y-1 text-xs">
              {report.unassigned.map((e) => (
                <li key={e.id}>• {e.full_name || e.email} has no team assigned.</li>
              ))}
            </ul>
          </div>
        )}

        {departments.length === 0 && (
          <p className="text-muted-foreground text-sm">
            No teams yet — create them in Settings.
          </p>
        )}
      </div>
    </section>
  );
}
