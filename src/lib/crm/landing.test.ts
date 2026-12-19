import { describe, expect, it } from "vitest";
import { hostingerDashboardScreen, hostingerLanding, isSocialOnly, SOCIAL_ONLY_PAGES } from "./landing";

describe("hostingerLanding", () => {
  it("customer opens portal", () => expect(hostingerLanding(["customer"])).toBe("/portal"));
  it("vendor opens vendors", () => expect(hostingerLanding(["vendor"])).toBe("/vendors"));
  it("finance opens payments", () => expect(hostingerLanding(["finance_executive"])).toBe("/payments"));
  it("sales opens leads", () => expect(hostingerLanding(["sales_executive"])).toBe("/leads"));
  it("HR opens HRMS", () => expect(hostingerLanding(["hr_head"])).toBe("/hrms"));
  it("delivery team opens projects", () => expect(hostingerLanding(["team_member"])).toBe("/projects"));
  it("Social Media team member opens the Social Media dashboard", () => {
    expect(hostingerLanding(["team_member"], true)).toBe("/social-media");
    expect(hostingerLanding(["team_head"], true)).toBe("/social-media");
  });
  it("only the Super Admin keeps the main dashboard when in the Social Media team", () => {
    expect(hostingerLanding(["super_admin"], true)).toBe("/dashboard");
    expect(hostingerLanding(["sales_executive"], true)).toBe("/social-media");
    expect(hostingerLanding(["sales_executive"], false)).toBe("/leads");
  });
  it("Super Admin opens the main dashboard", () => expect(hostingerLanding(["super_admin", "hr_head"])).toBe("/dashboard"));

  it("HR Dashboard menu opens the work dashboard instead of redirecting to HRMS", () => {
    expect(hostingerDashboardScreen(["hr_head"])).toBe("work-dashboard");
    expect(hostingerDashboardScreen(["hr_executive"])).toBe("work-dashboard");
  });

  it("Super Admin Dashboard opens the work dashboard, not the lead desk", () => {
    expect(hostingerDashboardScreen(["super_admin"])).toBe("work-dashboard");
    expect(hostingerDashboardScreen(["super_admin", "hr_head"])).toBe("work-dashboard");
  });

  it("other Hostinger dashboard destinations stay unchanged", () => {
    expect(hostingerDashboardScreen(["finance_executive"])).toBe("finance-desk");
    expect(hostingerDashboardScreen(["sales_executive"])).toBe("sales-dashboard");
    expect(hostingerDashboardScreen(["team_member"])).toBe("role-home");
  });
});

describe("isSocialOnly", () => {
  it("Social Media team members see only Social Media", () => {
    expect(isSocialOnly(["team_member"], true)).toBe(true);
    expect(isSocialOnly(["team_head"], true)).toBe(true);
  });
  it("their pages hold no sales, lead, finance or project screen", () => {
    for (const page of ["/leads", "/quotations", "/payments", "/projects", "/dashboard", "/followups"]) {
      expect(SOCIAL_ONLY_PAGES).not.toContain(page);
    }
    expect(SOCIAL_ONLY_PAGES).toContain("/social-media");
  });
  it("a Social Media person with a sales, finance or HR role still sees only Social Media", () => {
    expect(isSocialOnly(["sales_executive", "team_member"], true)).toBe(true);
    expect(isSocialOnly(["finance_executive"], true)).toBe(true);
    expect(hostingerLanding(["sales_executive", "team_member"], true)).toBe("/social-media");
    expect(hostingerLanding(["hr_executive"], true)).toBe("/social-media");
    expect(hostingerLanding(["super_admin"], true)).toBe("/dashboard");
  });
  it("other teams and the Super Admin keep their own screens", () => {
    expect(isSocialOnly(["team_member"], false)).toBe(false);
    expect(isSocialOnly(["sales_executive"], false)).toBe(false);
    expect(isSocialOnly(["super_admin"], true)).toBe(false);
    expect(isSocialOnly([], true)).toBe(false);
  });
});
