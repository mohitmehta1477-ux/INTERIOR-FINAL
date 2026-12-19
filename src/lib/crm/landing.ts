import { FINANCE_ROLES, HR_ROLES, type Role } from "./types";

export type LandingPath = "/portal" | "/vendors" | "/payments" | "/leads" | "/hrms" | "/projects" | "/dashboard" | "/social-media";

/** Hostinger home screen for each role, so every user opens their own work area after sign-in. */
export function hostingerLanding(roles: readonly Role[], socialMedia = false): LandingPath {
  const staff = roles.filter((r) => r !== "customer");
  if (staff.length === 0) return "/portal";
  if (staff.every((r) => r === "vendor")) return "/vendors";
  // The Super Admin opens the main CRM dashboard, never a single team's desk.
  if (staff.includes("super_admin")) return "/dashboard";
  // Anyone onboarded into the Social Media team opens that desk, whatever other role the account carries.
  if (socialMedia) return "/social-media";
  if (staff.some((r) => FINANCE_ROLES.includes(r))) return "/payments";
  if (staff.some((r) => r === "sales_head" || r === "sales_executive")) return "/leads";
  if (staff.some((r) => HR_ROLES.includes(r))) return "/hrms";
  // People onboarded into the Social Media team open their own dashboard there.
  return socialMedia ? "/social-media" : "/projects";
}

export type HostingerDashboardScreen = "finance-desk" | "sales-dashboard" | "work-dashboard" | "role-home";

/** Dashboard selection is separate from sign-in landing for Super Admin and HR. */
export function hostingerDashboardScreen(roles: readonly Role[]): HostingerDashboardScreen {
  if (roles.includes("super_admin") || roles.some((role) => HR_ROLES.includes(role))) return "work-dashboard";
  const landing = hostingerLanding(roles);
  if (landing === "/payments") return "finance-desk";
  if (landing === "/leads") return "sales-dashboard";
  return "role-home";
}

/** Pages a Social Media-only person may open: their team's desk and their own HR self-service. */
export const SOCIAL_ONLY_PAGES: readonly string[] = ["/social-media", "/my-hr"];

/**
 * True for everyone onboarded into the Social Media team, whatever other role the account carries.
 * They see only Social Media; only the Super Admin keeps every screen.
 */
export function isSocialOnly(roles: readonly Role[], socialMedia: boolean): boolean {
  return socialMedia && roles.length > 0 && !roles.includes("super_admin");
}
