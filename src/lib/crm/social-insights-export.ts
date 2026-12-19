/** Browser-safe: the analytics dashboard and the work reports as Excel sheets and PDF tables. The Excel file keeps raw numbers
 * (minutes, seconds) so they can be added up; the PDF shows them as the screen does. A figure not reported reads "N/A" in both. */
import { deliverFile } from "./file-download";
import { buildReportPdf, type PdfReport, type PdfTable } from "./report-pdf";
import { fig, formatDay, formatFigure, formatMoment, NA, type DayRange, type FigureFormat, type InsightPlatform, type InsightPost, type SocialInsights, type SocialWorkReport } from "./social-insights";
import {
  PLATFORM_METRICS, contentSplit, kindName, onTimePercent, overviewKpis, platformKpis, workByPlatform, workKpis,
  type InsightView, type Kpi, type MetricDef, type PlatformView,
} from "./social-insights-view";
import { buildWorkbook, XLSX_MIME, type Cell, type Sheet } from "./xlsx";

const NAMES: Record<string, string> = { youtube: "YouTube", facebook: "Facebook", instagram: "Instagram" };
const name = (platform: string) => NAMES[platform] ?? platform;
const PLATFORM_VIEWS: PlatformView[] = ["youtube", "facebook", "instagram"];
const isPlatformView = (value: string): value is PlatformView => PLATFORM_VIEWS.some((view) => view === value);
const UNITS: Partial<Record<FigureFormat, string>> = { minutes: " (minutes)", seconds: " (seconds)" };
const withUnit = (def: { title: string; format: FigureFormat }) => `${def.title}${UNITS[def.format] ?? ""}`;
const label = (value: string) => value.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
const hours = (seconds: number) => Math.round((seconds / 3600) * 100) / 100;

export const periodText = (range: DayRange) => `${formatDay(range.from)} to ${formatDay(range.to)}`;
export const exportName = (prefix: string, range: DayRange, extension: string) => `${prefix}-${range.from}-to-${range.to}.${extension}`;
/** When each account was last read, or why there is nothing to read. */
export function syncText(platform: InsightPlatform): string {
  if (!platform.connected) return "Not connected";
  const read = formatMoment(platform.lastSuccessAt);
  if (!read) return platform.lastAttemptAt ? "Last reading did not succeed" : "Not read yet";
  return platform.lastError ? `Last read ${read}; the latest reading did not succeed` : `Last read ${read}`;
}

function shown(data: SocialInsights, view: InsightView): InsightPlatform[] {
  return view === "overview" ? data.platforms : data.platforms.filter((p) => p.platform === view);
}
function kpiGroups(data: SocialInsights, view: InsightView): { group: string; cards: Kpi[] }[] {
  const each = shown(data, view).flatMap((p) => (isPlatformView(p.platform) ? [{ group: name(p.platform), cards: platformKpis(p, p.platform) }] : []));
  return view === "overview" ? [{ group: "All platforms", cards: overviewKpis(data) }, ...each] : each;
}
/** Every figure the chosen platforms report by day; a platform without a figure leaves it empty. */
function dailyColumns(platforms: InsightPlatform[]): MetricDef[] {
  const columns: MetricDef[] = [];
  for (const p of platforms) for (const def of isPlatformView(p.platform) ? PLATFORM_METRICS[p.platform] : []) if (!columns.some((c) => c.key === def.key)) columns.push(def);
  return columns;
}

export function insightSheets(data: SocialInsights, view: InsightView, posts: InsightPost[]): Sheet[] {
  const platforms = shown(data, view), columns = dailyColumns(platforms);
  const sheets: Sheet[] = [
    { name: "Period", widths: [28, 44], rows: [["Item", "Value"], ["These days", periodText(data)], ["Compared with", periodText(data.previous)], ["Days", data.days], ...platforms.map((p): Cell[] => [`${name(p.platform)} account`, syncText(p)])] },
    { name: "Summary", widths: [18, 30, 16, 16, 12, 34], rows: [["Platform", "Figure", "These days", "Days before", "Change %", "Note"], ...kpiGroups(data, view).flatMap(({ group, cards }) => cards.map((card): Cell[] => [group, withUnit(card), card.value, card.note ? "" : card.previous, card.note ? "" : card.growth, card.note ?? ""]))] },
    { name: "Daily", widths: [14, 14], rows: [["Day", "Platform", ...columns.map(withUnit)], ...platforms.flatMap((p) => p.daily.map((d): Cell[] => [d.day, name(p.platform), ...columns.map((def) => (isPlatformView(p.platform) && PLATFORM_METRICS[p.platform].some((m) => m.key === def.key) ? fig(d.figures, def.key) : null))]))] },
  ];
  const youtube = platforms.find((p) => p.platform === "youtube");
  if (youtube) sheets.push({ name: "Shorts vs long-form", widths: [22], rows: [["Kind", "Views", "Share of views %", "Watch time (minutes)", "Likes", "Comments", "Shares", "Published in these days"], ...contentSplit(youtube, data.posts, data).map((row): Cell[] => [row.title, row.views, row.share, row.watchMinutes, row.likes, row.comments, row.shares, row.published])] });
  sheets.push({
    name: "Content", widths: [48, 12, 10, 14, 12, 14, 16, 12, 10, 12, 10, 10, 12, 50],
    rows: [["Title", "Platform", "Kind", "Published", "Length (seconds)", "Views in these days", "Watch time in these days (minutes)", "Views", "Likes", "Comments", "Shares", "Reach", "From the CRM", "Link"],
      ...posts.map((post): Cell[] => [post.title || "Untitled post", name(post.platform), kindName(post.kind), post.publishedDay ?? "", post.durationSeconds, post.period?.views ?? null, post.period?.watchMinutes ?? null, post.lifetime.views, post.lifetime.likes, post.lifetime.comments, post.lifetime.shares, post.lifetime.reach, post.fromCrm ? "Yes" : "No", post.url ?? ""])],
  });
  return sheets;
}

const PDF_CONTENT_ROWS = 40;
export function insightPdf(data: SocialInsights, view: InsightView, posts: InsightPost[]): PdfReport {
  const platforms = shown(data, view);
  const tables: PdfTable[] = kpiGroups(data, view).map(({ group, cards }) => ({
    title: group,
    columns: [{ label: "Figure", width: 40 }, { label: "These days", width: 20, right: true }, { label: "Days before", width: 20, right: true }, { label: "Change", width: 20, right: true }],
    rows: cards.map((card) => [card.note ? `${card.title} (${card.note.toLowerCase()})` : card.title, formatFigure(card.value, card.format), card.note ? "" : formatFigure(card.previous, card.format), card.note ? "" : formatFigure(card.growth, "percent")]),
  }));
  const youtube = platforms.find((p) => p.platform === "youtube");
  if (youtube) tables.push({
    title: "YouTube: Shorts versus long-form",
    columns: [{ label: "Kind", width: 26 }, { label: "Views", width: 12, right: true }, { label: "Share", width: 10, right: true }, { label: "Watch time", width: 14, right: true }, { label: "Likes", width: 10, right: true }, { label: "Comments", width: 12, right: true }, { label: "Shares", width: 10, right: true }],
    rows: contentSplit(youtube, data.posts, data).map((row) => [row.title, formatFigure(row.views), formatFigure(row.share, "percent"), formatFigure(row.watchMinutes, "minutes"), formatFigure(row.likes), formatFigure(row.comments), formatFigure(row.shares)]),
  });
  tables.push({
    title: posts.length > PDF_CONTENT_ROWS ? `Content (first ${PDF_CONTENT_ROWS} of ${posts.length}; the Excel file has all)` : "Content",
    columns: [{ label: "Title", width: 40 }, { label: "Platform", width: 11 }, { label: "Kind", width: 8 }, { label: "Published", width: 13 }, { label: "Views in days", width: 12, right: true }, { label: "Views", width: 10, right: true }, { label: "Likes", width: 9, right: true }, { label: "Comments", width: 10, right: true }, { label: "Shares", width: 9, right: true }, { label: "Reach", width: 10, right: true }],
    rows: posts.slice(0, PDF_CONTENT_ROWS).map((post) => [post.title || "Untitled post", name(post.platform), kindName(post.kind), formatDay(post.publishedDay), formatFigure(post.period?.views), formatFigure(post.lifetime.views), formatFigure(post.lifetime.likes), formatFigure(post.lifetime.comments), formatFigure(post.lifetime.shares), formatFigure(post.lifetime.reach)]),
    empty: "No post matches these filters.",
  });
  return {
    title: `Social media analytics: ${view === "overview" ? "all platforms" : name(view)}`,
    lines: [`${periodText(data)}, compared with ${periodText(data.previous)}`, ...platforms.map((p) => `${name(p.platform)}: ${syncText(p)}`), `${NA} means the platform did not report that figure.`],
    tables,
  };
}

export type WorkPart = "publishing" | "employees";
const when = (iso: string | null) => formatMoment(iso) ?? "";

export function workSheets(report: SocialWorkReport, part: WorkPart): Sheet[] {
  const period: Sheet = { name: "Period", widths: [28, 44], rows: [["Item", "Value"], ["These days", periodText(report)], ["Compared with", periodText(report.previous)], ["Days", report.days]] };
  if (part === "publishing") return [
    period,
    { name: "By platform", widths: [16], rows: [["Platform", "Published", "Scheduled", "Failed", "Views", "Likes", "Comments", "Shares", "Reach"], ...workByPlatform(report).map((row): Cell[] => [name(row.platform), row.published, row.scheduled, row.failed, row.views, row.likes, row.comments, row.shares, row.reach])] },
    { name: "Posts", widths: [44, 12, 12, 24, 16, 22, 10, 10, 12, 10, 10, 24, 50], rows: [["Task", "Platform", "Status", "Published or scheduled", "Category", "Employee", "Views", "Likes", "Comments", "Shares", "Reach", "Figures read", "Link"], ...report.publications.map((p): Cell[] => [p.title, name(p.platform), label(p.status), when(p.publishedAt ?? p.scheduledAt), label(p.category), p.assignee ?? "", p.views, p.likes, p.comments, p.shares, p.reach, when(p.readAt), p.url ?? ""])] },
  ];
  return [
    period,
    { name: "Totals", widths: [24, 14, 14, 12], rows: [["Figure", "These days", "Days before", "Change %"], ...workKpis(report, ["assigned", "submitted", "approved", "completed", "onTime", "revisions", "published"]).map((card): Cell[] => [card.title, card.value, card.previous, card.growth])] },
    { name: "Employees", widths: [28], rows: [["Employee", "Assigned", "Submitted", "Approved", "Completed", "Completed on time", "On time %", "Revisions asked", "Posts published", "Views", "Likes", "Comments", "Shares", "Time worked (hours)"], ...report.employees.map((e): Cell[] => [e.name, e.assigned, e.submitted, e.approved, e.completed, e.onTime, onTimePercent(e), e.revisions, e.published, e.views, e.likes, e.comments, e.shares, hours(e.trackedSeconds)])] },
  ];
}

const PDF_WORK_ROWS = 60;
const right = (labelText: string, width = 10) => ({ label: labelText, width, right: true });
export function workPdf(report: SocialWorkReport, part: WorkPart): PdfReport {
  const lines = [`${periodText(report)}, compared with ${periodText(report.previous)}`, `${NA} means the figure was not read from the platform.`];
  if (part === "publishing") return {
    title: "Publishing report", lines,
    tables: [
      { title: "By platform", columns: [{ label: "Platform", width: 20 }, right("Published"), right("Scheduled"), right("Failed"), right("Views"), right("Likes"), right("Comments"), right("Shares"), right("Reach")], rows: workByPlatform(report).map((row) => [name(row.platform), String(row.published), String(row.scheduled), String(row.failed), formatFigure(row.views), formatFigure(row.likes), formatFigure(row.comments), formatFigure(row.shares), formatFigure(row.reach)]) },
      { title: report.publications.length > PDF_WORK_ROWS ? `Posts (first ${PDF_WORK_ROWS} of ${report.publications.length}; the Excel file has all)` : "Posts", empty: "No post was published or scheduled in these days.",
        columns: [{ label: "Task", width: 32 }, { label: "Platform", width: 11 }, { label: "Status", width: 11 }, { label: "When", width: 20 }, { label: "Employee", width: 18 }, right("Views", 9), right("Likes", 8), right("Comments", 10), right("Shares", 8)],
        rows: report.publications.slice(0, PDF_WORK_ROWS).map((p) => [p.title, name(p.platform), label(p.status), when(p.publishedAt ?? p.scheduledAt), p.assignee ?? "", formatFigure(p.views), formatFigure(p.likes), formatFigure(p.comments), formatFigure(p.shares)]) },
    ],
  };
  return {
    title: "Employee report", lines,
    tables: [
      { title: "Totals", columns: [{ label: "Figure", width: 40 }, right("These days", 20), right("Days before", 20), right("Change", 20)], rows: workKpis(report, ["assigned", "submitted", "approved", "completed", "onTime", "revisions", "published"]).map((card) => [card.title, formatFigure(card.value), formatFigure(card.previous), formatFigure(card.growth, "percent")]) },
      { title: "Employees", empty: "No work in these days.",
        columns: [{ label: "Employee", width: 26 }, right("Assigned"), right("Submitted"), right("Approved"), right("Completed"), right("On time"), right("Revisions"), right("Published"), right("Views"), right("Time worked", 12)],
        rows: report.employees.map((e) => [e.name, String(e.assigned), String(e.submitted), String(e.approved), String(e.completed), formatFigure(onTimePercent(e), "percent"), String(e.revisions), String(e.published), formatFigure(e.views), `${hours(e.trackedSeconds)} h`]) },
    ],
  };
}

const blobOf = (bytes: Uint8Array, type: string) => new Blob([new Uint8Array(bytes)], { type });
export const downloadWorkbook = (sheets: Sheet[], filename: string) => deliverFile(blobOf(buildWorkbook(sheets), XLSX_MIME), filename);
export const downloadPdf = async (report: PdfReport, filename: string) => deliverFile(blobOf(await buildReportPdf(report), "application/pdf"), filename);
