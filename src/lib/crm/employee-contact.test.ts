import { describe, expect, it } from "vitest";
import { employeeContactSchema } from "./employee-contact";

describe("employee onboarding contact numbers", () => {
  it("requires both phone numbers", () => {
    expect(employeeContactSchema.safeParse({ phone: "9876543210" }).success).toBe(false);
    expect(employeeContactSchema.safeParse({ personalPhone: "9876543210" }).success).toBe(false);
  });

  it("normalizes and preserves separate professional and personal contacts", () => {
    expect(employeeContactSchema.parse({ phone: "+91 98765-43210", personalPhone: "87654 32109" })).toEqual({
      phone: "+919876543210", personalPhone: "8765432109",
    });
  });

  it("rejects blank, short and invalid numbers", () => {
    for (const invalid of ["", "12345", "98765abc10", "12345678901234"]) {
      expect(employeeContactSchema.safeParse({ phone: invalid, personalPhone: "9876543210" }).success).toBe(false);
      expect(employeeContactSchema.safeParse({ phone: "9876543210", personalPhone: invalid }).success).toBe(false);
    }
  });
});