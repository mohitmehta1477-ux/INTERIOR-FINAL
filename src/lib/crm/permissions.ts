// Module / action permission model shared by the UI and the adapter.

export type PermModule =
  | "leads"
  | "quotations"
  | "payments"
  | "projects"
  | "followups"
  | "team"
  | "performance"
  | "hrms"
  | "audit"
  | "settings";

export type PermAction = "view" | "create" | "edit" | "delete" | "export";

export const PERM_MODULES: { value: PermModule; label: string; to: string }[] = [
  { value: "leads", label: "Lead desk", to: "/leads" },
  { value: "quotations", label: "Quotations", to: "/quotations" },
  { value: "payments", label: "Finance desk", to: "/payments" },
  { value: "projects", label: "Projects", to: "/projects" },
  { value: "followups", label: "Follow-ups", to: "/followups" },
  { value: "team", label: "Teams", to: "/team" },
  { value: "performance", label: "Performance", to: "/performance" },
  { value: "hrms", label: "HRMS", to: "/hrms" },
  { value: "audit", label: "Audit trail", to: "/audit" },
  { value: "settings", label: "Settings", to: "/settings" },
];

export const PERM_ACTIONS: { value: PermAction; label: string }[] = [
  { value: "view", label: "View" },
  { value: "create", label: "Create" },
  { value: "edit", label: "Edit" },
  { value: "delete", label: "Delete" },
  { value: "export", label: "Export" },
];

export interface UserPermission {
  id: string;
  user_id: string;
  module: PermModule;
  action: PermAction;
  granted_by: string | null;
  /** ISO timestamp. `null` = permanent. */
  expires_at: string | null;
  note: string | null;
  created_at: string;
}

export function isActive(p: UserPermission, now: Date = new Date()): boolean {
  return !p.expires_at || new Date(p.expires_at).getTime() > now.getTime();
}

export function activePermissions(list: UserPermission[]): UserPermission[] {
  const now = new Date();
  return list.filter((p) => isActive(p, now));
}

export function hasPermission(
  list: UserPermission[],
  module: PermModule,
  action: PermAction,
): boolean {
  return activePermissions(list).some((p) => p.module === module && p.action === action);
}

export function moduleLabel(m: string): string {
  return PERM_MODULES.find((x) => x.value === m)?.label ?? m;
}

/** Human text for an expiry, e.g. "expires in 3h 20m" or "permanent". */
export function expiryLabel(p: UserPermission): string {
  if (!p.expires_at) return "Permanent";
  const ms = new Date(p.expires_at).getTime() - Date.now();
  if (ms <= 0) return "Expired";
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `Expires in ${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Expires in ${hrs}h ${mins % 60}m`;
  return `Expires in ${Math.floor(hrs / 24)}d ${hrs % 24}h`;
}
