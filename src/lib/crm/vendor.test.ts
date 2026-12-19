import { describe, expect, it } from "vitest";
import { vendorAccountSchema, vendorBidSchema, vendorOpportunitySchema, vendorTotal } from "./vendor";
describe("Vendor rates and onboarding", () => {
  it("requires complete address, pincode and contact", () => {
    expect(vendorAccountSchema.safeParse({ fullName: "Test", email: "vendor@example.test", password: "sample-pass", phone: "98765 43210", address: "Test address", pincode: "110001" }).success).toBe(true);
    expect(vendorAccountSchema.safeParse({ pincode: "11000" }).success).toBe(false);
  });
  it("rejects missing, negative and invalid rates", () => {
    const projectId = "00000000-0000-4000-8000-000000000001";
    for (const rates of [[], [0], [-2], [Infinity], [NaN]]) expect(vendorBidSchema.safeParse({ projectId, rates }).success).toBe(false);
    expect(vendorBidSchema.safeParse({ projectId, rates: [120, 30.5] }).success).toBe(true);
  });
  it("uses quantities and rounds each item", () => {
    expect(vendorTotal([{ index: 0, name: "Work", quantity: 2, unit: "sqft", description: null }, { index: 1, name: "Other", quantity: null, unit: null, description: null }], [10.123, 5])).toBe(25.25);
  });
  it("strips customer prices and other vendors' bids from opportunities", () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const parsed = vendorOpportunitySchema.parse({ projectId: id, quotationId: id,
      projectName: "Execution", customerName: "Customer", pincode: "110001", selected: null,
      total_amount: 90000, customer_email: "private@example.test", bids: [{ total: 1 }],
      items: [{ index: 0, name: "Work", description: null, quantity: 2, unit: "sqft", rate: 500, amount: 1000 }],
      bid: { rates: [100], total: 200, submitted_at: "2026-10-15T00:00:00Z" },
    });
    expect(parsed).not.toHaveProperty("total_amount");
    expect(parsed).not.toHaveProperty("customer_email");
    expect(parsed).not.toHaveProperty("bids");
    expect(parsed.items[0]).not.toHaveProperty("rate");
    expect(parsed.items[0]).not.toHaveProperty("amount");
    expect(parsed.bid?.rates).toEqual([100]);
  });
});