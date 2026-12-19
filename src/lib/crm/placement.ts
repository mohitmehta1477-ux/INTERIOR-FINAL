import type { Employee } from "./types";

export type Viewer = {
  id: string | null;
  isAdmin: boolean;
  canManage: boolean;
  departmentId: string | null;
};

/** A head only arranges his own team; a super admin arranges everyone. */
export function canPlace(viewer: Viewer, emp: Employee): boolean {
  if (!viewer.canManage) return false;
  if (emp.id === viewer.id) return false;
  if (viewer.isAdmin) return true;
  return viewer.departmentId !== null && emp.department_id === viewer.departmentId;
}

/** All ids that report (directly or indirectly) to `rootId`. */
export function downlineOf(employees: Employee[], rootId: string): Set<string> {
  const downline = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const e of employees) {
      if (e.manager_id && (e.manager_id === rootId || downline.has(e.manager_id))) {
        if (!downline.has(e.id)) {
          downline.add(e.id);
          changed = true;
        }
      }
    }
  }
  return downline;
}

/** Everyone the viewer may place this person under: active, not self, not already
 *  reporting (directly or indirectly) to them, and inside the same team. */
export function eligibleManagers(
  viewer: Viewer,
  employees: Employee[],
  emp: Employee,
): Employee[] {
  const downline = downlineOf(employees, emp.id);
  return employees.filter(
    (e) =>
      e.is_active &&
      e.id !== emp.id &&
      !downline.has(e.id) &&
      (viewer.isAdmin || e.department_id === emp.department_id || e.id === viewer.id),
  );
}

/** Super admin sees every team; a head sees only his own team's tree. */
export function visibleTreePeople(viewer: Viewer, employees: Employee[]): Employee[] {
  if (viewer.isAdmin) return employees;
  return employees.filter(
    (e) => e.department_id === viewer.departmentId || e.id === viewer.id,
  );
}
