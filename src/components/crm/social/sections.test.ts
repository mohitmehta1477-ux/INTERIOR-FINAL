import { describe, expect, it } from "vitest";
import { isOverdue, previewKind, socialFileUrl, workDone } from "./shared";
import { SOCIAL_SECTIONS, SOCIAL_VIEWS, socialLevel, socialSection, visibleViews } from "./sections";

const views = (tab: Parameters<typeof visibleViews>[0], level: Parameters<typeof visibleViews>[1]) => visibleViews(tab, level).map((v) => v.view);

describe("Social Media side menu", () => {
  it("has six direct entries, in this order", () => {
    expect(SOCIAL_SECTIONS.map((s) => s.label)).toEqual(["Dashboard", "Tasks", "Content & Publishing", "Ad Campaigns", "Reports", "Settings"]);
  });

  it("keeps the reports in four tabs", () => {
    expect(SOCIAL_VIEWS.reports.map((v) => v.label)).toEqual(["Social Media Analytics", "Marketing & Ads", "Employee Performance", "Publishing"]);
  });

  it("shows an Employee only their own tasks, targets and performance", () => {
    expect(views("tasks", "employee")).toEqual(["list", "board", "revisions", "plan"]);
    expect(views("content", "employee")).toEqual(["approved", "calendar", "media"]);
    expect(views("reports", "employee")).toEqual(["employees"]);
    expect(views("settings", "employee")).toEqual(["team"]);
  });

  it("adds approvals, publishing, every report and the activity log for a Manager and the Head", () => {
    for (const level of ["manager", "head"] as const) {
      expect(views("tasks", level)).toContain("approvals");
      expect(views("content", level)).toContain("publishing");
      expect(views("reports", level)).toEqual(["social", "marketing", "employees", "publishing"]);
      expect(views("settings", level)).toEqual(["team", "activity"]);
    }
  });

  it("keeps API settings and data management for the Super Admin only", () => {
    expect(views("settings", "superAdmin")).toEqual(["team", "activity", "api", "data"]);
    expect(socialSection("settings", "head", "api")).toMatchObject({ tab: "settings", view: "team" });
    expect(socialSection("settings", "manager", "data")).toMatchObject({ tab: "settings", view: "team" });
    expect(socialSection("settings", "superAdmin", "data")).toMatchObject({ tab: "settings", view: "data" });
  });

  it("opens the Dashboard for an unknown address and the first allowed part for a hidden one", () => {
    expect(socialSection("nonsense", "superAdmin").tab).toBe("overview");
    expect(socialSection(undefined, "employee").tab).toBe("overview");
    expect(socialSection("reports", "employee", "marketing")).toMatchObject({ tab: "reports", view: "employees" });
    expect(socialSection("tasks", "employee", "approvals")).toMatchObject({ tab: "tasks", view: "list" });
  });

  it("still opens the right screen for the old 23 addresses", () => {
    expect(socialSection("review", "manager")).toMatchObject({ tab: "tasks", view: "approvals" });
    expect(socialSection("planning", "employee")).toMatchObject({ tab: "tasks", view: "plan" });
    expect(socialSection("media", "employee")).toMatchObject({ tab: "content", view: "media" });
    expect(socialSection("social-report", "head")).toMatchObject({ tab: "reports", view: "social" });
    expect(socialSection("performance", "employee")).toMatchObject({ tab: "reports", view: "employees" });
    expect(socialSection("settings", "superAdmin")).toMatchObject({ tab: "settings", view: "team" });
  });

  it("reads the level from what the server reported", () => {
    expect(socialLevel({ superAdmin: true, head: true, manager: true })).toBe("superAdmin");
    expect(socialLevel({ superAdmin: false, head: true, manager: true })).toBe("head");
    expect(socialLevel({ superAdmin: false, head: false, manager: true })).toBe("manager");
    expect(socialLevel({ superAdmin: false, head: false, manager: false })).toBe("employee");
  });
});

describe("completed and overdue on every screen", () => {
  it("treats approved work as done and never as overdue", () => {
    const past = "2026-01-01T00:00:00Z", now = Date.parse("2026-06-01T00:00:00Z");
    expect(workDone("approved")).toBe(true);
    expect(workDone("head_review")).toBe(false);
    expect(isOverdue({ status: "approved", deadline: past }, now)).toBe(false);
    expect(isOverdue({ status: "scheduled", deadline: past }, now)).toBe(false);
    expect(isOverdue({ status: "submitted", deadline: past }, now)).toBe(true);
    expect(isOverdue({ status: "in_progress", deadline: "2026-07-01T00:00:00Z" }, now)).toBe(false);
  });
});

describe("Social Media file preview", () => {
  it("plays videos, shows images and only opens other files", () => {
    expect(previewKind("video/mp4")).toBe("video");
    expect(previewKind("image/png")).toBe("image");
    expect(previewKind("application/pdf")).toBe("file");
  });

  it("reads and downloads through the access-checked address", () => {
    expect(socialFileUrl("a b")).toBe("/api/hostinger/social-media/a%20b");
    expect(socialFileUrl("a b", true)).toBe("/api/hostinger/social-media/a%20b?download");
  });
});
