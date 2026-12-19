import { describe, expect, it } from "vitest";
import { replaceDepartmentHead, replaceEmployeeManager } from "./hierarchy-updates";
import type { Department, Employee } from "./types";

const departments: Department[] = [
  { id: "design", name: "Design", description: null, head_id: "pankaj" },
  { id: "sales", name: "Sales", description: null, head_id: "sales-head" },
];

const employee = (id: string, full_name: string): Employee => ({
  id,
  full_name,
  email: null,
  company: null,
  employee_code: null,
  designation: null,
  designation_id: null,
  phone: null,
  department_id: null,
  manager_id: "pankaj",
  manager_locked: true,
  is_active: true,
  joined_on: "2026-01-01",
  roles: [],
});

const employees: Employee[] = [
  employee("rishabh", "Rishabh Bahuguna"),
  employee("vishal", "Vishal"),
];

describe("HRMS hierarchy cache updates", () => {
  it("replaces the previous Design head with Rishi without changing another team", () => {
    const updated = replaceDepartmentHead(departments, "design", "rishi");

    expect(updated[0]?.head_id).toBe("rishi");
    expect(updated[0]?.head_id).not.toBe("pankaj");
    expect(updated[1]?.head_id).toBe("sales-head");
  });

  it("replaces only Rishabh's previous reporting manager", () => {
    const updated = replaceEmployeeManager(employees, "rishabh", "rishi");

    expect(updated[0]?.manager_id).toBe("rishi");
    expect(updated[0]?.manager_id).not.toBe("pankaj");
    expect(updated[0]?.manager_locked).toBe(true);
    expect(updated[1]?.manager_id).toBe("pankaj");
  });
});
