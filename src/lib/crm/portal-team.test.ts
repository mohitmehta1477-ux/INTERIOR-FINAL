import { describe, expect, it } from "vitest";
import { buildPortalTeam } from "./portal-team";

describe("customer portal project team", () => {
  const contacts = [
    { id: "sales", full_name: "Tapasya", designation: "Sales", phone: "1111111111" },
    { id: "designer", full_name: "Vikash", designation: "Designer", phone: "2222222222" },
    { id: "head", full_name: "Pankaj", designation: "Head", phone: "3333333333" },
  ];

  it("retains the parent design team for an execution project without an owner", () => {
    const team = buildPortalTeam([
      { userId: "sales", role: "Sales person" },
      { userId: "designer", role: "Design project lead" },
      { userId: "head", role: "Design Head" },
      { userId: "designer", role: "Design handover by" },
    ], contacts);
    expect(team.map((p) => p.name)).toEqual(["Tapasya", "Vikash", "Pankaj"]);
    expect(team[1]).toEqual({ name: "Vikash", role: "Design project lead · Design handover by", phone: "2222222222" });
  });

  it("deduplicates involvement and does not include unrelated contacts", () => {
    expect(buildPortalTeam([
      { userId: "designer", role: "Project lead" },
      { userId: "designer", role: "Project lead" },
    ], contacts)).toEqual([{ name: "Vikash", role: "Project lead", phone: "2222222222" }]);
  });
});