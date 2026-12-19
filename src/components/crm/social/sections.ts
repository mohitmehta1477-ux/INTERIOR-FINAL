import { ClipboardList, Clapperboard, ChartPie, LayoutDashboard, MousePointerClick, Settings } from "lucide-react";

/** Who a person is inside the Social Media team. Each level sees everything the level before it sees. */
export const SOCIAL_LEVELS = ["employee", "manager", "head", "superAdmin"] as const;
export type SocialLevel = (typeof SOCIAL_LEVELS)[number];

/** The level the server reported for the signed-in person. */
export function socialLevel(flags: { superAdmin: boolean; head: boolean; manager: boolean }): SocialLevel {
  if (flags.superAdmin) return "superAdmin";
  if (flags.head) return "head";
  return flags.manager ? "manager" : "employee";
}
const rank = (level: SocialLevel) => SOCIAL_LEVELS.indexOf(level);

/** The six direct entries of the side menu, in menu order. Everyone in the team sees all six; what is inside follows their level. */
export const SOCIAL_SECTIONS = [
  { tab: "overview", label: "Dashboard", icon: LayoutDashboard },
  { tab: "tasks", label: "Tasks", icon: ClipboardList },
  { tab: "content", label: "Content & Publishing", icon: Clapperboard },
  { tab: "ads", label: "Ad Campaigns", icon: MousePointerClick },
  { tab: "reports", label: "Reports", icon: ChartPie },
  { tab: "settings", label: "Settings", icon: Settings },
] as const;
export type SocialTab = (typeof SOCIAL_SECTIONS)[number]["tab"];

/** The parts inside each menu entry, shown as tabs at the top of the page. `from` is the lowest level that sees a part. */
export const SOCIAL_VIEWS: Record<SocialTab, readonly { view: string; label: string; from: SocialLevel }[]> = {
  overview: [{ view: "home", label: "Dashboard", from: "employee" }],
  tasks: [
    { view: "list", label: "All tasks", from: "employee" },
    { view: "board", label: "Board", from: "employee" },
    { view: "approvals", label: "Approvals", from: "manager" },
    { view: "revisions", label: "Revisions", from: "employee" },
    { view: "plan", label: "Monthly plan & targets", from: "employee" },
  ],
  content: [
    { view: "approved", label: "Ready to publish", from: "employee" },
    { view: "publishing", label: "Publishing", from: "manager" },
    { view: "calendar", label: "Content calendar", from: "employee" },
    { view: "media", label: "Media library", from: "employee" },
  ],
  ads: [{ view: "campaigns", label: "Campaigns", from: "employee" }],
  reports: [
    { view: "social", label: "Social Media Analytics", from: "manager" },
    { view: "marketing", label: "Marketing & Ads", from: "manager" },
    { view: "employees", label: "Employee Performance", from: "employee" },
    { view: "publishing", label: "Publishing", from: "manager" },
  ],
  settings: [
    { view: "team", label: "Team & roles", from: "employee" },
    { view: "activity", label: "Activity log", from: "manager" },
    { view: "api", label: "API settings", from: "superAdmin" },
    { view: "data", label: "Data management", from: "superAdmin" },
  ],
};

/** Addresses from before the menu was simplified (23 entries) still open the same screen. */
const LEGACY: Record<string, readonly [SocialTab, string]> = {
  board: ["tasks", "board"], assign: ["tasks", "list"], review: ["tasks", "approvals"], "head-review": ["tasks", "approvals"], deadlines: ["tasks", "approvals"],
  revisions: ["tasks", "revisions"], planning: ["tasks", "plan"], approved: ["content", "approved"], publishing: ["content", "publishing"], calendar: ["content", "calendar"],
  media: ["content", "media"], activity: ["settings", "activity"], performance: ["reports", "employees"], productivity: ["reports", "employees"],
  "marketing-report": ["reports", "marketing"], "social-report": ["reports", "social"], published: ["reports", "publishing"], summary: ["reports", "employees"], team: ["settings", "team"],
};

/** The parts of a menu entry a level may open, in tab order. */
export function visibleViews(tab: SocialTab, level: SocialLevel) {
  return SOCIAL_VIEWS[tab].filter((item) => rank(item.from) <= rank(level));
}

/** The screen a `tab` and `sub` value in the address open. Anything unknown opens the Dashboard; a part the level may not
 * see opens the first part of that entry it may. The server refuses the data of a hidden part as well. */
export function socialSection(tab: unknown, level: SocialLevel, sub?: unknown) {
  const legacy = typeof tab === "string" ? LEGACY[tab] : undefined;
  const section = SOCIAL_SECTIONS.find((item) => item.tab === (legacy ? legacy[0] : tab)) ?? SOCIAL_SECTIONS[0];
  const views = visibleViews(section.tab, level);
  const wanted = legacy && typeof sub !== "string" ? legacy[1] : sub;
  const view = views.find((item) => item.view === wanted) ?? views[0]!;
  return { ...section, view: view.view, viewLabel: view.label, views };
}
