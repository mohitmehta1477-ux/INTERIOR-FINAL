import { describe, expect, it } from "vitest";
import { combined, formatFigure, growthPercent, pageOf, performers, presetRange, sortRows, sumGiven, type InsightPlatform } from "./social-insights";

const platform = (name: string, current: Record<string, number | null>, previous: Record<string, number | null>): InsightPlatform => ({
  platform: name, connected: true, followers: null, lifetimeViews: null, lifetimePosts: null, lastSuccessAt: null, lastAttemptAt: null, lastError: null,
  current: { figures: current, daysReported: 1 }, previous: { figures: previous, daysReported: 1 }, daily: [], previousDaily: [],
});

const value = (row: { views: number | null }) => row.views;
describe("analytics dashboard rules", () => {
  it("turns each date filter into its days", () => {
    const today = "2026-03-10";
    expect(presetRange("today", today)).toEqual({ from: "2026-03-10", to: "2026-03-10" });
    expect(presetRange("yesterday", today)).toEqual({ from: "2026-03-09", to: "2026-03-09" });
    expect(presetRange("7d", today)).toEqual({ from: "2026-03-04", to: "2026-03-10" });
    expect(presetRange("30d", today)).toEqual({ from: "2026-02-09", to: "2026-03-10" });
    expect(presetRange("month", today)).toEqual({ from: "2026-03-01", to: "2026-03-10" });
    expect(presetRange("last-month", today)).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(presetRange("custom", today)).toBeNull();
  });

  it("shows a figure that was not reported as N/A, never as zero", () => {
    expect(formatFigure(null)).toBe("N/A");
    expect(formatFigure(undefined, "minutes")).toBe("N/A");
    expect(formatFigure(0)).toBe("0");
    expect(formatFigure(125, "seconds")).toBe("2:05");
    expect(formatFigure(90, "minutes")).toBe("1.5 h");
    expect(formatFigure(7, "signed")).toBe("+7");
    expect(sumGiven([null, undefined])).toBeNull();
  });

  it("gives growth against the previous period only when both sides exist", () => {
    expect(growthPercent(150, 100)).toBe(50);
    expect(growthPercent(80, 100)).toBe(-20);
    expect(growthPercent(80, null)).toBeNull();
    expect(growthPercent(null, 100)).toBeNull();
    expect(growthPercent(80, 0)).toBeNull();
  });

  it("adds platforms together without comparing unlike sets", () => {
    const yt = platform("youtube", { views: 300 }, { views: 150 }), fb = platform("facebook", { views: 100 }, {}), ig = platform("instagram", {}, { views: 900 });
    expect(combined([yt, ig], () => "views")).toEqual({ current: 300, previous: 150 });
    expect(combined([yt, fb], () => "views")).toEqual({ current: 400, previous: null });
    expect(combined([ig], () => "views")).toEqual({ current: null, previous: null });
  });

  it("sorts with unreported values last, pages the list and picks top and lowest without repeats", () => {
    const rows = [{ id: "a", views: 5 }, { id: "b", views: null }, { id: "c", views: 50 }, { id: "d", views: 0 }];
    expect(sortRows(rows, value, true).map((r) => r.id)).toEqual(["c", "a", "d", "b"]);
    expect(sortRows(rows, value, false).map((r) => r.id)).toEqual(["d", "a", "c", "b"]);
    expect(pageOf(rows, 9, 3)).toMatchObject({ page: 1, pages: 2, rows: [{ id: "d" }] });
    const picked = performers(rows, value, 2);
    expect(picked.top.map((r) => r.id)).toEqual(["c", "a"]);
    expect(picked.lowest.map((r) => r.id)).toEqual(["d"]);
  });
});
