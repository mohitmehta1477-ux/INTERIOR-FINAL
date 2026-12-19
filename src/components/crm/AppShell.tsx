import { useQuery, useQueryClient } from "@tanstack/react-query";
import { hostingerOps, useCrmFn } from "@/lib/crm/hostinger-ops";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  AlertTriangle,
  BarChart3,
  BadgeCheck,
  CalendarCheck,
  CalendarClock,
  ClipboardList,
  FileText,
  LayoutDashboard,
  Fingerprint,
  Mail,
  SquarePen,
  LogOut,
  Menu,
  ScrollText,
  ShieldCheck,
  Settings,
  Briefcase,
  Users,
  UserCog,
  Scale,
  Wallet,
  ChevronLeft,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { LOGO_URL } from "@/lib/brand";
import { listEscalations } from "@/lib/escalations.functions";
import { listMyApprovals } from "@/lib/approvals.functions";

import { NotificationBell } from "@/components/crm/NotificationBell";
import { SocialNav } from "@/components/crm/social/SocialNav";
import { socialLevel } from "@/components/crm/social/sections";
import { isSocialOnly, SOCIAL_ONLY_PAGES } from "@/lib/crm/landing";

import { Button } from "@/components/ui/button";
import { db } from "@/lib/crm/db";
import {
  hasPermission,
  type PermAction,
  type PermModule,
} from "@/lib/crm/permissions";
import {
  employeeRoleLabel,
  FINANCE_ROLES,
  HEAD_ROLES,
  HR_ROLES,
  MEMBER_ROLES,
  type Role,
} from "@/lib/crm/types";

type NavItem = {
  to: string;
  label: string;
  icon: typeof Users;
  roles: Role[];
  /** Permission module — a granted `view` right also unlocks this item. */
  mod?: PermModule;
};

// `roles` lists which roles may see the item. Super admin sees everything.
const LEADERS: Role[] = ["super_admin", ...HEAD_ROLES];
const ALL_STAFF: Role[] = ["super_admin", ...HEAD_ROLES, ...MEMBER_ROLES];
const FINANCE: Role[] = ["super_admin", ...FINANCE_ROLES];
/** Sales pipeline roles — leads, enquiry form, quotations, follow-ups. */
const SALES: Role[] = ["super_admin", "sales_head", "sales_executive"];
/** Delivery team — projects and escalations only. */
const DELIVERY: Role[] = ["team_head", "team_member"];
const SALES_AND_DELIVERY: Role[] = [...SALES, ...DELIVERY];

/** Pages HR-only staff may open (people ops + employee logins). */
const HR_ALLOWED = ["/dashboard", "/hrms", "/my-hr", "/my-team", "/settings"];
/** Pages finance-only staff may open. */
const FINANCE_ALLOWED = [
  "/dashboard",
  "/payments",
  "/reconciliation",
  "/escalations",
  "/approvals",
  "/sla",
  "/my-team",
  "/my-hr",
];
/** Pages delivery-only staff may open. */
const DELIVERY_ALLOWED = [
  "/social-media",
  "/dashboard",
  "/projects",
  "/escalations",
  "/approvals",
  "/sla",
  "/team",
  "/my-team",
  "/performance",
  "/my-hr",
];

const NAV: NavItem[] = [
  { to: "/vendors", label: "Vendor quotations", icon: Briefcase, roles: ["vendor"] },
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ALL_STAFF },
  { to: "/leads", label: "Lead desk", icon: ClipboardList, roles: SALES, mod: "leads" },
  { to: "/lead-link", label: "Form", icon: SquarePen, roles: SALES, mod: "leads" },
  { to: "/quotations", label: "Quotations", icon: FileText, roles: SALES, mod: "quotations" },
  {
    to: "/payments",
    label: "Finance desk",
    icon: Wallet,
    // Sales head gets a read-only view of his team's collections.
    roles: [...FINANCE, "sales_head"],
    mod: "payments",
  },
  {
    to: "/reconciliation",
    label: "Reconciliation",
    icon: Scale,
    roles: FINANCE,
    mod: "payments",
  },
  { to: "/projects", label: "Projects", icon: Briefcase, roles: SALES_AND_DELIVERY, mod: "projects" },
  { to: "/approvals", label: "Approvals", icon: BadgeCheck, roles: ["super_admin", "sales_head", "finance_head", "finance_manager", "team_head"] },
  { to: "/sla", label: "SLA board", icon: CalendarClock, roles: ["super_admin", "sales_head", "finance_head", "finance_manager", "team_head"] },
  { to: "/escalations", label: "Escalations", icon: AlertTriangle, roles: [...SALES_AND_DELIVERY, "finance_head", "finance_manager"], mod: "projects" },
  { to: "/followups", label: "Follow-ups", icon: CalendarClock, roles: SALES, mod: "followups" },
  { to: "/team", label: "Teams", icon: Users, roles: LEADERS, mod: "team" },
  { to: "/my-team", label: "My team", icon: UserCog, roles: ALL_STAFF },
  { to: "/permissions", label: "Permissions", icon: ShieldCheck, roles: LEADERS },
  { to: "/performance", label: "Performance", icon: BarChart3, roles: LEADERS, mod: "performance" },
  { to: "/my-hr", label: "My HR", icon: CalendarCheck, roles: ALL_STAFF },
  // Full people ops stays with HR and the super admin.
  { to: "/hrms", label: "HRMS", icon: UserCog, roles: ["super_admin", ...HR_ROLES], mod: "hrms" },

  { to: "/audit", label: "Audit trail", icon: ScrollText, roles: ["super_admin"], mod: "audit" },
  { to: "/mail-queue", label: "Mail queue", icon: Mail, roles: ["super_admin"] },
  { to: "/biometric-capture", label: "Biometric capture", icon: Fingerprint, roles: ["super_admin"] },
  {
    to: "/settings",
    label: "Settings",
    icon: Settings,
    roles: ["super_admin", "hr_head", "hr_executive"],
    mod: "settings",
  },
];



export function useCurrentUser() {
  return useQuery({ queryKey: ["me"], queryFn: () => db.getCurrentUser() });
}

/** Extra rights granted to the signed-in user by a head or super admin. */
export function useMyPermissions() {
  return useQuery({
    queryKey: ["my-permissions"],
    queryFn: () => db.listMyPermissions(),
  });
}

/** `can("leads", "edit")` — true by granted permission (role checks stay per-page). */
export function useCan() {
  const perms = useMyPermissions();
  const list = perms.data ?? [];
  return (module: PermModule, action: PermAction) =>
    hasPermission(list, module, action);
}


const SIDEBAR_KEY = "crm-sidebar";

export function AppShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const me = useCurrentUser();
  const [open, setOpen] = useState(false);
  // Desktop only: the side menu folds to icons; the choice is remembered on this device.
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => setCollapsed(window.localStorage.getItem(SIDEBAR_KEY) === "collapsed"), []);
  const toggleCollapsed = () => {
    window.localStorage.setItem(SIDEBAR_KEY, collapsed ? "open" : "collapsed");
    setCollapsed(!collapsed);
  };
  const listEsc = useCrmFn(listEscalations, hostingerOps.listEscalations);
  const escQuery = useQuery({
    queryKey: ["escalations"],
    queryFn: () => listEsc({ data: {} }),
    enabled: !!me.data && !me.data.roles.includes("vendor"),
    refetchInterval: 60_000,
  });
  const openEscalations = (escQuery.data ?? []).filter((e) => e.status !== "closed").length;
  const listAppr = useCrmFn(listMyApprovals, hostingerOps.listMyApprovals);
  const apprQuery = useQuery({
    queryKey: ["my-approvals"],
    queryFn: () => listAppr(),
    enabled: !!me.data && !me.data.roles.includes("vendor") && !me.data.roles.includes("customer"),
    refetchInterval: 60_000,
  });
  const pendingApprovals = apprQuery.data?.length ?? 0;

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await db.signOut();
    void navigate({ to: "/", replace: true });
  }

  const roles = me.data?.roles ?? [];
  const isSuperAdmin = me.data?.isSuperAdmin ?? false;
  const socialMedia = me.data?.socialMedia ?? false;
  // Everyone onboarded into the Social Media team sees only Social Media, whatever other role the account carries.
  const socialOnly = !isSuperAdmin && isSocialOnly(roles, socialMedia);
  const vendorOnly = !socialOnly && roles.length > 0 && roles.every((r) => r === "vendor");
  const myPerms = useMyPermissions();
  const grants = myPerms.data ?? [];
  // HR staff (without any other role) stay inside people ops only.
  const hrOnly =
    !socialOnly &&
    !isSuperAdmin &&
    roles.length > 0 &&
    roles.every((r) => HR_ROLES.includes(r));
  // Finance staff (without any other role) stay inside the finance desk.
  const financeOnly =
    !socialOnly &&
    !isSuperAdmin &&
    roles.length > 0 &&
    roles.every((r) => FINANCE_ROLES.includes(r));
  // Delivery staff (without any other role) stay inside projects/escalations.
  const deliveryOnly =
    !socialOnly &&
    !isSuperAdmin &&
    roles.length > 0 &&
    roles.every((r) => r === "team_head" || r === "team_member");

  const nav = NAV.filter(
    (item) =>
      isSuperAdmin ||
      item.roles.some((r) => roles.includes(r)) ||
      (item.mod ? hasPermission(grants, item.mod, "view") : false),
  )
    .filter((item) => !hrOnly || HR_ALLOWED.includes(item.to))
    .filter((item) => !financeOnly || FINANCE_ALLOWED.includes(item.to))
    .filter((item) => !deliveryOnly || DELIVERY_ALLOWED.includes(item.to))
    .filter((item) => !socialOnly || SOCIAL_ONLY_PAGES.includes(item.to))
    .filter((item) => !vendorOnly || item.to === "/vendors")
    .filter((item) => !isSuperAdmin || item.to !== "/vendors");


  // Customers only ever belong in their project portal.
  const customerOnly = !socialOnly && roles.length > 0 && roles.every((r) => r === "customer");
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  useEffect(() => {
    if (vendorOnly && pathname !== "/vendors") void navigate({ to: "/vendors", replace: true });
  }, [vendorOnly, pathname, navigate]);
  useEffect(() => {
    if (me.data && !me.data.socialMedia && pathname.startsWith("/social-media")) void navigate({ to: "/dashboard", replace: true });
  }, [me.data, pathname, navigate]);
  useEffect(() => {
    if (customerOnly) void navigate({ to: "/portal", replace: true });
  }, [customerOnly, navigate]);
  useEffect(() => {
    if (hrOnly && !HR_ALLOWED.some((p) => pathname.startsWith(p))) {
      void navigate({ to: "/hrms", replace: true });
    }
  }, [hrOnly, pathname, navigate]);
  useEffect(() => {
    if (financeOnly && !FINANCE_ALLOWED.some((p) => pathname.startsWith(p))) {
      void navigate({ to: "/payments", replace: true });
    }
  }, [financeOnly, pathname, navigate]);
  useEffect(() => {
    if (deliveryOnly && !DELIVERY_ALLOWED.some((p) => pathname.startsWith(p))) {
      void navigate({ to: "/projects", replace: true });
    }
  }, [deliveryOnly, pathname, navigate]);
  useEffect(() => {
    if (socialOnly && !SOCIAL_ONLY_PAGES.some((p) => pathname.startsWith(p))) {
      void navigate({ to: "/social-media", replace: true });
    }
  }, [socialOnly, pathname, navigate]);




  const sidebar = (
    <div className="flex h-full min-h-0 flex-col gap-4 px-4 py-5">
      <Link
        to={socialOnly ? "/social-media" : "/dashboard"}
        className="group flex items-center gap-3 px-2"
        onClick={() => setOpen(false)}
      >
        <span className="min-w-0">
          <img
            src={LOGO_URL}
            alt="Interior Home Expert"
            className="h-10 w-auto max-w-[190px] object-contain transition-transform duration-300 group-hover:scale-[1.03]"
          />
          
        </span>
      </Link>

      <nav className="min-h-0 flex-1 overflow-y-auto pr-1 flex flex-col gap-0.5">
        {/* Social Media sections show only to people onboarded into that team and the Super Admin. */}
        {socialMedia ? <SocialNav level={socialLevel({ superAdmin: isSuperAdmin, head: me.data?.socialHead ?? false, manager: me.data?.socialManager ?? false })} onNavigate={() => setOpen(false)} /> : null}
        {nav.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            onClick={() => setOpen(false)}
            title={item.label}
            className="nav-item group"
            activeProps={{ className: "nav-item-active" }}
          >
            <item.icon className="size-[1.05rem] shrink-0 opacity-70 transition-opacity duration-300 group-hover:opacity-100" />
            <span className="sidebar-label truncate">{item.label}</span>
            {item.to === "/approvals" && pendingApprovals > 0 && (
              <span className="sidebar-label bg-destructive text-destructive-foreground ml-auto rounded-full px-1.5 py-0.5 text-[0.65rem] font-semibold leading-none">
                {pendingApprovals}
              </span>
            )}
            {item.to === "/escalations" && openEscalations > 0 && (
              <span className="sidebar-label bg-destructive text-destructive-foreground ml-auto rounded-full px-1.5 py-0.5 text-[0.65rem] font-semibold leading-none">
                {openEscalations}
              </span>
            )}
          </Link>
        ))}
      </nav>

      <div className="hairline shrink-0 border-t pt-3 pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center gap-2 px-1">
          <span className="sidebar-label bg-linear-to-br from-primary to-primary-glow text-primary-foreground flex size-9 shrink-0 items-center justify-center rounded-full font-display text-sm font-semibold">
            {(me.data?.profile?.full_name || "?").trim().charAt(0).toUpperCase()}
          </span>
          <div className="sidebar-label min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">
              {me.data?.profile?.full_name || "Signed in"}
            </p>
            <p className="text-muted-foreground truncate text-[11px]">
              {employeeRoleLabel(roles, me.data?.profile?.designation) || "No role yet"}
            </p>
          </div>
          <span className="hidden md:block">
            <NotificationBell />
          </span>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="mt-3 w-full justify-start rounded-lg text-destructive hover:text-destructive"
          onClick={signOut}
        >
          <LogOut className="size-4" /> <span className="sidebar-label">Sign out</span>
        </Button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen md:flex">
      <aside data-collapsed={collapsed} className={`bg-sidebar hairline sticky top-0 z-20 hidden h-screen shrink-0 border-r transition-[width] duration-200 md:block ${collapsed ? "w-[4.5rem]" : "w-[16.5rem]"}`}>
        {sidebar}
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? "Expand menu" : "Collapse menu"}
          aria-expanded={!collapsed}
          className="bg-card text-muted-foreground hover:text-primary absolute top-7 -right-3 grid size-6 place-items-center rounded-full border shadow-soft transition-colors"
        >
          <ChevronLeft className={collapsed ? "size-3.5 rotate-180 transition-transform" : "size-3.5 transition-transform"} />
        </button>
      </aside>

      <header className="bg-card/80 hairline sticky top-0 z-30 flex items-center justify-between border-b px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-xl md:hidden">
        <Link to="/dashboard" className="flex items-center gap-2.5">
          <img src={LOGO_URL} alt="Interior Home Expert" className="h-8 w-auto max-w-[170px] object-contain" />
        </Link>
        <div className="flex items-center gap-0.5">
          <NotificationBell />
          <Button
            variant="ghost"
            size="icon"
            aria-label="Sign out"
            onClick={signOut}
            className="text-destructive hover:text-destructive"
          >
            <LogOut className="size-5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Toggle menu"
            onClick={() => setOpen((v) => !v)}
          >
            <Menu className="size-5" />
          </Button>
        </div>
      </header>

      {open ? (
        <>
          <button
            aria-label="Close menu"
            className="bg-foreground/30 fixed inset-0 z-40 backdrop-blur-[2px] md:hidden"
            onClick={() => setOpen(false)}
          />
          <aside className="bg-sidebar hairline fixed inset-y-0 left-0 z-50 w-[16.5rem] border-r shadow-float md:hidden">
            {sidebar}
          </aside>
        </>
      ) : null}

      <main className="w-full max-w-6xl px-4 py-6 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-10 lg:px-10">
        {children}
      </main>
    </div>
  );
}

