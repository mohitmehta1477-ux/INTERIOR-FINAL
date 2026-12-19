import type { Department, Employee } from "./types";

/** Replace the appointed head in cached team data without retaining the old head. */
export function replaceDepartmentHead(
  departments: Department[],
  departmentId: string,
  headId: string | null,
): Department[] {
  return departments.map((department) =>
    department.id === departmentId ? { ...department, head_id: headId } : department,
  );
}

/** Replace one employee's reporting line in every cached employee list. */
export function replaceEmployeeManager(
  employees: Employee[],
  userId: string,
  managerId: string | null,
): Employee[] {
  return employees.map((employee) =>
    employee.id === userId
      ? { ...employee, manager_id: managerId, manager_locked: managerId !== null }
      : employee,
  );
}
