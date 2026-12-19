import { strFromU8, unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import type { InsightPlatform, InsightPost, SocialInsights, SocialWorkReport } from "./social-insights";
import { insightPdf, insightSheets, workSheets } from "./social-insights-export";
import { contentSplit, filterPosts, overviewKpis, performanceMeasure, platformKpis, trendSeries, workByPlatform } from "./social-insights-view";
import { buildReportPdf } from "./report-pdf";
import { buildWorkbook, columnName, sheetName } from "./xlsx";

const platform = (name: string, current: Record<string, number | null>, previous: Record<string, number | null>, followers: number | null = null): InsightPlatform => ({
  platform: name, connected: true, followers, lifetimeViews: null, lifetimePosts: null, lastSuccessAt: "2026-12-18T10:35:00.000Z", lastAttemptAt: "2026-12-18T10:35:00.000Z", lastError: null,
  current: { figures: current, daysReported: 2 }, previous: { figures: previous, daysReported: 2 },
  daily: [{ day: "2026-12-17", figures: { views: 40 } }, { day: "2026-12-18", figures: {} }], previousDaily: [{ day: "2026-12-15", figures: { views: 10 } }, { day: "2026-12-16", figures: { views: 20 } }],
});
const post = (id: string, name: string, kind: string, day: string, views: number | null, period: number | null = null): InsightPost => ({
  platform: name, id, title: `Post ${id}`, url: null, publishedAt: `${day}T06:00:00.000Z`, publishedDay: day, kind, thumbnail: null, durationSeconds: null, fromCrm: false, fetchedAt: null,
  lifetime: { views, likes: null, comments: null, shares: null, reach: null },
  period: name === "youtube" ? { views: period, watchMinutes: null, likes: null, comments: null, shares: null, subscribers: null } : null,
});
const data: SocialInsights = {
  ready: true, from: "2026-12-17", to: "2026-12-18", previous: { from: "2026-12-15", to: "2026-12-16" }, days: 2,
  platforms: [
    platform("youtube", { views: 300, shorts_views: 225, long_views: 75, subscribers_net: 4 }, { views: 200, subscribers_net: 2 }, 1000),
    platform("facebook", { views: 100, reach: 80 }, { views: 50, reach: 100 }, 500),
    platform("instagram", { reach: 60 }, {}, null),
  ],
  posts: [post("a", "youtube", "short", "2026-12-17", 900, 120), post("b", "youtube", "video", "2026-12-01", 5000, 30), post("c", "instagram", "reel", "2026-12-18", null), post("d", "facebook", "image", "2026-12-18", 70)],
};
const sheetText = (bytes: Uint8Array, file: string) => strFromU8(unzipSync(bytes)[file] ?? new Uint8Array());

describe("analytics dashboard figures", () => {
  it("adds platforms for the Overview and compares only with what the days before reported", () => {
    const cards = overviewKpis(data), card = (key: string) => cards.find((c) => c.key === key);
    expect(card("views")).toMatchObject({ value: 400, previous: 250, growth: 60 });
    // Instagram reported reach now but not before, so the total has nothing fair to compare with.
    expect(card("reach")).toMatchObject({ value: 140, previous: null, growth: null });
    expect(card("audience_total")?.value).toBe(1500);
    expect(card("published")?.value).toBe(3);
  });

  it("keeps an unreported platform figure empty on its cards and in the day-by-day line", () => {
    const youtube = data.platforms[0]!;
    expect(platformKpis(youtube, "youtube").find((c) => c.key === "watch_minutes")).toMatchObject({ value: null, growth: null });
    expect(trendSeries(youtube, "views")).toEqual([
      { day: "2026-12-17", label: "17 Dec", current: 40, previous: 10, previousDay: "2026-12-15" },
      { day: "2026-12-18", label: "18 Dec", current: null, previous: 20, previousDay: "2026-12-16" },
    ]);
  });

  it("splits YouTube between Shorts and long-form by share of views", () => {
    const rows = contentSplit(data.platforms[0]!, data.posts, data);
    expect(rows.map((r) => [r.key, r.views, r.share, r.published])).toEqual([["shorts", 225, 75, 1], ["long", 75, 25, 0], ["live", null, null, null]]);
  });

  it("filters the content list by tab, kind, days and title, and ranks YouTube by views earned in the days", () => {
    const base = { view: "overview" as const, kind: "all" as const, only: false, q: "", range: data };
    expect(filterPosts(data.posts, { ...base, kind: "short" }).map((p) => p.id)).toEqual(["a", "c"]);
    expect(filterPosts(data.posts, { ...base, view: "youtube", only: true }).map((p) => p.id)).toEqual(["a"]);
    expect(filterPosts(data.posts, { ...base, q: "post D" }).map((p) => p.id)).toEqual(["d"]);
    expect(filterPosts(data.posts, { ...base, q: "post D" }, false)).toHaveLength(4);
    const youtube = data.posts.filter((p) => p.platform === "youtube");
    expect(youtube.map(performanceMeasure("youtube", youtube).value)).toEqual([120, 30]);
    expect(data.posts.map(performanceMeasure("overview", data.posts).value)).toEqual([900, 5000, null, 70]);
  });
});

describe("Excel and PDF export", () => {
  it("writes a workbook Excel can open, with numbers as numbers and a missing figure as N/A", () => {
    const files = unzipSync(buildWorkbook([{ name: "Views/Reach: 2026", rows: [["Title", "Views"], ["Tom & <Jerry>", 12], ["Quiet", null]] }]));
    expect(Object.keys(files).toSorted()).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml"]);
    const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]!);
    expect(sheet).toContain('<c r="B2"><v>12</v></c>');
    expect(sheet).toContain("Tom &amp; &lt;Jerry&gt;");
    expect(sheet).toContain('<c r="B3" t="inlineStr"><is><t xml:space="preserve">N/A</t></is></c>');
    expect(strFromU8(files["xl/workbook.xml"]!)).toContain('name="Views Reach  2026"');
    expect(sheetName("x".repeat(40))).toHaveLength(31);
    expect([0, 25, 26, 27, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "AB", "ZZ", "AAA"]);
  });

  it("exports the tab on screen: its figures, days and the posts given", () => {
    const sheets = insightSheets(data, "youtube", data.posts.filter((p) => p.platform === "youtube"));
    expect(sheets.map((s) => s.name)).toEqual(["Period", "Summary", "Daily", "Shorts vs long-form", "Content"]);
    const summary = sheets[1]!.rows;
    expect(summary.find((row) => row[1] === "Views")).toEqual(["YouTube", "Views", 300, 200, 50, ""]);
    expect(summary.find((row) => row[1] === "Watch time (minutes)")?.slice(2, 5)).toEqual([null, null, null]);
    expect(summary.every((row) => row[0] === "Platform" || row[0] === "YouTube")).toBe(true);
    expect(sheets[4]!.rows).toHaveLength(3);
    const all = insightSheets(data, "overview", data.posts);
    // Facebook reports no likes, so that cell is empty rather than zero.
    const daily = all[2]!.rows, likes = daily[0]!.indexOf("Likes");
    expect(daily.find((row) => row[1] === "Facebook")?.[likes]).toBeNull();
    expect(sheetText(buildWorkbook(all), "xl/worksheets/sheet5.xml")).toContain("Post d");
  });

  it("makes a PDF with every table, leaving out characters the PDF font cannot print", async () => {
    const report = insightPdf(data, "overview", [{ ...data.posts[0]!, title: "दिवाली ऑफर 🎉 Sale" }]);
    expect(report.tables.map((t) => t.title)).toEqual(["All platforms", "YouTube", "Facebook", "Instagram", "YouTube: Shorts versus long-form", "Content"]);
    expect(report.lines[0]).toBe("17 Dec 2026 to 18 Dec 2026, compared with 15 Dec 2026 to 16 Dec 2026");
    const pdf = await PDFDocument.load(await buildReportPdf(report));
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(1);
  });

  it("reports publishing per platform from confirmed posts only", () => {
    const counts = { assigned: 2, submitted: 2, approved: 1, completed: 1, onTime: 1, revisions: 0, published: 1 };
    const publication = { taskId: "t", title: "Reel", category: "social_media", assignee: "Asha", url: null, scheduledAt: null, publishedAt: "2026-12-18T05:00:00.000Z", likes: null, comments: null, shares: null, reach: null, readAt: null };
    const report: SocialWorkReport = {
      from: data.from, to: data.to, previous: data.previous, days: 2, canManage: true, totals: counts, previousTotals: { ...counts, assigned: 1 }, failed: [{ platform: "facebook", count: 2 }],
      employees: [{ ...counts, id: "e", name: "Asha", views: 40, likes: null, comments: null, shares: null, trackedSeconds: 5400 }],
      publications: [{ ...publication, platform: "instagram", status: "published", views: 40 }, { ...publication, platform: "instagram", status: "scheduled", views: 999 }],
    };
    const rows = workByPlatform(report), instagram = rows.find((r) => r.platform === "instagram"), facebook = rows.find((r) => r.platform === "facebook");
    expect(instagram).toMatchObject({ published: 1, scheduled: 1, failed: 0, views: 40, likes: null });
    expect(facebook).toMatchObject({ published: 0, failed: 2, views: null });
    const employees = workSheets(report, "employees")[2]!.rows;
    expect(employees[1]).toEqual(["Asha", 2, 2, 1, 1, 1, 100, 0, 1, 40, null, null, null, 1.5]);
    expect(workSheets(report, "employees")[1]!.rows[1]).toEqual(["Assigned", 2, 1, 100]);
  });
});
