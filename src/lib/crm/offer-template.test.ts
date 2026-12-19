import { describe, expect, it } from "vitest";
import { ctcBreakup } from "./offer-template";

describe("offer CTC breakup", () => {
  it("matches the standard 6 lakh letter", () => {
    expect(ctcBreakup(600000)).toEqual([
      ["Basic Salary", 300000],
      ["House Rent Allowance (HRA)", 150000],
      ["Leave Travel Allowance", 12000],
      ["Telephone Allowance", 6000],
      ["Medical Allowance", 12000],
      ["Special Allowance incl. Employer Contribution", 120000],
    ]);
  });
  it("components always add up to CTC", () => {
    const sum = ctcBreakup(733333).reduce((s, [, v]) => s + v, 0);
    expect(sum).toBe(733333);
  });
});
