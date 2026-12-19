import { toNumber } from "@/lib/checked";

// Plain, backend-agnostic domain types.
// These intentionally avoid Supabase/Postgres specific types so the same
// shapes can be served later by a MySQL (Hostinger) API.

export type Role =
  | "super_admin"
  | "sales_head"
  | "sales_executive"
  | "team_head"
  | "team_member"
  | "finance_head"
  | "finance_manager"
  | "finance_executive"
  | "hr_head"
  | "hr_executive"
  | "customer"
  | "vendor";

/** Roles that can see their whole downline (team head level). */
export const HEAD_ROLES: Role[] = ["sales_head", "team_head", "finance_head", "hr_head"];
/** Roles that only see their own data. */
export const MEMBER_ROLES: Role[] = [
  "sales_executive",
  "team_member",
  "finance_manager",
  "finance_executive",
  "hr_executive",
];
/** Finance desk roles, top of the chain first. */
export const FINANCE_ROLES: Role[] = [
  "finance_head",
  "finance_manager",
  "finance_executive",
];
/** HR desk — the only people who create employee logins and salary slips. */
export const HR_ROLES: Role[] = ["hr_head", "hr_executive"];


/**
 * The workflow has exactly three sequential stages:
 * FOLLOW-UP → INTERESTED → QUALIFIED.
 * The other values only exist for historical rows / closed leads.
 */
export type LeadStatus =
  | "follow_up"
  | "interested"
  | "qualified"
  | "lost"
  | "cancelled"
  | "new"
  | "contacted"
  | "consultation_proposed"
  | "site_visit_proposed"
  | "quotation_sent"
  | "payment_pending";

/** The three fixed stages, in order. */
export const LEAD_STAGES = ["follow_up", "interested", "qualified"] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];

/** Anything legacy is read as the stage it maps onto. */
export const toStage = (s: LeadStatus): LeadStatus =>
  s === "quotation_sent" || s === "payment_pending"
    ? "interested"
    : s === "new" ||
        s === "contacted" ||
        s === "consultation_proposed" ||
        s === "site_visit_proposed"
      ? "follow_up"
      : s;


export type ProjectType =
  | "modular_kitchen"
  | "wardrobe"
  | "full_home"
  | "office"
  | "renovation"
  | "other";

export type ActivityType =
  | "call"
  | "whatsapp"
  | "email"
  | "meeting"
  | "site_visit"
  | "quotation"
  | "follow_up"
  | "note";

export interface Lead {
  id: string;
  user_id: string;
  assigned_to: string;
  created_by: string | null;
  name: string;
  phone: string | null;
  email: string | null;
  city: string | null;
  project_type: ProjectType;
  budget: number | null;
  status: LeadStatus;
  source: string | null;
  notes: string | null;
  next_follow_up: string | null;
  closed_at: string | null;
  lead_code?: string | null;
  state?: string | null;
  requirement?: string | null;
  bhk?: string | null;
  area_sqft?: number | null;
  layout_url?: string | null;
  picture_url?: string | null;
  created_at: string;
  updated_at: string;
}

export type LeadInput = Pick<
  Lead,
  | "name"
  | "phone"
  | "email"
  | "city"
  | "project_type"
  | "budget"
  | "status"
  | "source"
  | "notes"
  | "next_follow_up"
> & { assigned_to?: string; area_sqft?: number | null; requirement?: string | null };


export interface Profile {
  id: string;
  full_name: string | null;
  email: string | null;
  company: string | null;
  employee_code: string | null;
  designation: string | null;
  designation_id: string | null;
  phone: string | null;
  department_id: string | null;
  manager_id: string | null;
  manager_locked: boolean;
  is_active: boolean;
  joined_on: string;
}

export interface Employee extends Profile {
  roles: Role[];
}

export interface Department {
  id: string;
  name: string;
  description: string | null;
  head_id: string | null;
}

export interface Activity {
  id: string;
  lead_id: string;
  user_id: string;
  activity_type: ActivityType;
  outcome: string | null;
  notes: string | null;
  duration_minutes: number | null;
  scheduled_for: string | null;
  completed_at: string;
  created_at: string;
}

export type ActivityInput = Pick<
  Activity,
  "lead_id" | "activity_type" | "outcome" | "notes" | "duration_minutes"
>;

export interface AuditEntry {
  id: string;
  actor_id: string | null;
  entity_type: string;
  entity_id: string;
  entity_label: string | null;
  action: string;
  field_name: string | null;
  old_value: string | null;
  new_value: string | null;
  created_at: string;
}

export interface Target {
  id: string;
  user_id: string;
  period_month: string;
  revenue_target: number;
  lead_target: number;
}

export interface Service {
  id: string;
  name: string;
  department_id: string | null;
  default_amount: number;
  is_active: boolean;
}

export interface QuotationItem {
  service_id: string | null;
  name: string;
  amount: number;
  /** Rate per sq. ft. (area lines) or per unit (manual lines). */
  rate?: number;
  /** Manual line extras. */
  description?: string | null;
  quantity?: number;
  unit?: string;
  /** Area-driven service line taken from the lead (never typed twice). */
  kind?: "service" | "manual";
}

export type QuotationStatus =
  | "draft"
  | "sent"
  | "viewed"
  | "approved"
  | "denied"
  | "expired"
  | "paid"
  | "cancelled";

/** Default rate applied to every quotation line. */
export const DEFAULT_RATE_PER_SQFT = 100;
/** A revision may not discount more than this. */
export const MAX_DISCOUNT_PERCENT = 25;
/** An executive may discount up to this much on his own. */
export const EXECUTIVE_MAX_DISCOUNT_PERCENT = 5;
/** A team head may discount up to this much (and approve up to it too). */
export const HEAD_MAX_DISCOUNT_PERCENT = 10;
/** GST applied when the toggle is on. */
export const GST_PERCENT = 18;

/** PDF / UI heading for a version: V1 is the original, later ones revisions. */
export const quotationVersionTitle = (version: number) =>
  version <= 1 ? "ORIGINAL QUOTATION — V1" : `REVISED QUOTATION — V${version}`;

export interface Quotation {
  id: string;
  lead_id: string;
  created_by: string | null;
  quote_number: string;
  customer_name: string;
  customer_email: string | null;
  items: QuotationItem[];
  total_amount: number;
  advance_amount: number;
  notes: string | null;
  /** One of QuotationStatus, or an internal stage such as "pending_head" or "superseded". */
  status: string;
  assigned_department_id: string | null;
  public_token: string;
  customer_remark: string | null;
  payment_reference: string | null;
  version: number;
  root_quotation_id: string | null;
  revision_note: string | null;
  area_sqft: number | null;
  rate_per_sqft: number;
  apons: number;
  mrp: number;
  discount_percent: number;
  gst_enabled: boolean;
  gst_amount: number;
  subtotal: number;
  superseded_at: string | null;
  sent_at: string;
  decided_at: string | null;
  paid_at: string | null;
  created_at: string;
}

/** Shared money maths so the dialog, the server and the PDF always agree. */
export function computeQuotationTotals(input: {
  items: { amount: number }[];
  apons: number;
  discountPercent: number;
  gstEnabled: boolean;
  /** Flat rupee discount, allowed from a revision onwards. */
  discountAmount?: number;
}) {
  const lines = input.items.reduce((s, i) => s + (toNumber(i.amount) || 0), 0);
  const subtotal = lines + (toNumber(input.apons) || 0);
  const percentPart =
    (subtotal * Math.min(Math.max(input.discountPercent, 0), MAX_DISCOUNT_PERCENT)) / 100;
  const flatPart = Math.max(0, Number(input.discountAmount) || 0);
  const discount = Math.min(subtotal, percentPart + flatPart);
  const taxable = subtotal - discount;
  const gst = input.gstEnabled ? (taxable * GST_PERCENT) / 100 : 0;
  return {
    lines,
    subtotal,
    discount,
    taxable,
    gst,
    total: Math.round(taxable + gst),
  };
}

/** Advance can be a share of the final total or a flat rupee figure. */
export function computeAdvance(input: {
  total: number;
  mode: "percent" | "fixed";
  percent: number;
  fixed: number;
}) {
  const total = Math.max(0, Math.round(input.total));
  const advance =
    input.mode === "percent"
      ? Math.round((total * Math.min(Math.max(input.percent, 0), 100)) / 100)
      : Math.min(total, Math.max(0, Math.round(input.fixed)));
  return { advance, balance: Math.max(0, total - advance) };
}

export type ProjectStatus = "in_progress" | "on_hold" | "completed" | "cancelled";

export interface ProjectRecord {
  id: string;
  parent_project_id?: string | null;
  lead_id: string;
  quotation_id: string | null;
  name: string;
  customer_name: string | null;
  customer_email: string | null;
  customer_user_id: string | null;
  department_id: string | null;
  owner_id: string | null;
  services: QuotationItem[];
  total_amount: number;
  advance_paid: number;
  /** One of ProjectStatus; kept as stored so an older value still shows. */
  status: string;
  start_date: string | null;
  end_date: string | null;
  notify_customer: boolean;
  created_at: string;
}

export const quotationStatusLabel = (s: string) =>
  (QUOTATION_STATUS_LABELS[s] ?? s);

const QUOTATION_STATUS_LABELS: Record<string, string> = {
    draft: "Draft — not sent",
    sent: "Awaiting customer",
    viewed: "Viewed by customer",
    approved: "Approved — advance pending",
    denied: "Rejected by customer",
    expired: "Expired",
    paid: "Advance paid",
    cancelled: "Cancelled",
};

export const quotationTone: Record<string, string> = {
  draft: "bg-muted text-muted-foreground",
  sent: "bg-secondary text-secondary-foreground",
  viewed: "bg-chart-2/20 text-foreground",
  approved: "bg-chart-4/25 text-foreground",
  denied: "bg-destructive/12 text-destructive",
  expired: "bg-destructive/8 text-muted-foreground",
  paid: "bg-primary text-primary-foreground",
  cancelled: "bg-destructive/12 text-destructive",
};


export interface CurrentUser {
  id: string;
  profile: Profile | null;
  roles: Role[];
  isSuperAdmin: boolean;
  isSalesHead: boolean;
  /** HR desk (or super admin) — may create employees and run payroll. */
  isHr: boolean;
  canManageTeam: boolean;
  /** Onboarded into the Social Media team (or Super Admin); only they see that module. */
  socialMedia: boolean;
  /** Head, Manager or Super Admin of that team; decides which Social Media menu entries show. */
  socialManager: boolean;
  /** Head of that team in HRMS (or Super Admin); adds the Head review entry. */
  socialHead: boolean;
}

/** The only stages a user can pick. Qualified is set by the system. */
export const LEAD_STATUSES: { value: LeadStatus; label: string }[] = [
  { value: "follow_up", label: "Follow-up" },
  { value: "interested", label: "Interested" },
  { value: "qualified", label: "Qualified" },
];

/** Stages a user may set by hand — Qualified needs an approved payment. */
export const SELECTABLE_STATUSES: { value: LeadStatus; label: string }[] = [
  { value: "follow_up", label: "Follow-up" },
  { value: "interested", label: "Interested" },
  { value: "lost", label: "Dead" },
];

/** Dead leads are frozen — no more work happens on them. */
export const isDead = (s: LeadStatus) => s === "lost";

const LEGACY_LABELS: Record<string, string> = {
  new: "Follow-up",
  contacted: "Follow-up",
  consultation_proposed: "Follow-up",
  site_visit_proposed: "Follow-up",
  quotation_sent: "Interested",
  payment_pending: "Interested",
  lost: "Dead",
  cancelled: "Cancelled",
};


/** Tailwind classes per stage — all semantic design tokens. */
export const statusTone: Record<LeadStatus, string> = {
  new: "bg-secondary text-secondary-foreground",
  contacted: "bg-accent/15 text-accent",
  follow_up: "bg-chart-2/20 text-foreground",
  interested: "bg-chart-4/25 text-foreground",
  consultation_proposed: "bg-chart-5/25 text-foreground",
  site_visit_proposed: "bg-chart-3/25 text-foreground",
  quotation_sent: "bg-primary/12 text-primary",
  payment_pending: "bg-chart-1/25 text-foreground",
  qualified: "bg-primary text-primary-foreground",
  lost: "bg-muted text-muted-foreground",
  cancelled: "bg-destructive/12 text-destructive",
};

/** A lead that is no longer in the active pipeline. */
export const isClosed = (s: string) =>
  s === "qualified" || s === "lost" || s === "cancelled";

/** A lead that turned into business. */
export const isConverted = (s: LeadStatus) => s === "qualified";

export const PROJECT_TYPES: { value: ProjectType; label: string }[] = [
  { value: "modular_kitchen", label: "Modular kitchen" },
  { value: "wardrobe", label: "Wardrobe" },
  { value: "full_home", label: "Full home interior" },
  { value: "office", label: "Office / commercial" },
  { value: "renovation", label: "Renovation" },
  { value: "other", label: "Other" },
];

export const ACTIVITY_TYPES: { value: ActivityType; label: string }[] = [
  { value: "call", label: "Call" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "email", label: "Email" },
  { value: "meeting", label: "Meeting" },
  { value: "site_visit", label: "Site visit" },
  { value: "quotation", label: "Quotation sent" },
  { value: "follow_up", label: "Follow-up" },
  { value: "note", label: "Note" },
];

export const ROLES: { value: Role; label: string }[] = [
  { value: "super_admin", label: "Super admin" },
  { value: "sales_head", label: "Sales head" },
  { value: "sales_executive", label: "Sales executive" },
  { value: "team_head", label: "Team head" },
  { value: "team_member", label: "Team member" },
  { value: "finance_head", label: "Finance head" },
  { value: "finance_manager", label: "Finance manager" },
  { value: "finance_executive", label: "Finance executive" },
  { value: "hr_head", label: "HR head" },
  { value: "hr_executive", label: "HR executive" },
];

export const statusLabel = (s: string) =>
  LEAD_STATUSES.find((x) => x.value === s)?.label ?? LEGACY_LABELS[s] ?? s;


export const projectTypeLabel = (p: string) =>
  PROJECT_TYPES.find((x) => x.value === p)?.label ?? p;

export const activityLabel = (a: ActivityType) =>
  ACTIVITY_TYPES.find((x) => x.value === a)?.label ?? a;

export const roleLabel = (r: Role) => ROLES.find((x) => x.value === r)?.label ?? r;

/**
 * Display the assigned position, without changing access: the designation HR saved for the
 * person, whatever their role (user rule, 17 Dec). Role names appear only when no designation
 * is saved.
 */
export const employeeRoleLabel = (roles: Role[], designation?: string | null) => {
  const title = designation?.trim() ?? '';
  if (title) return title;
  return [...new Set(roles.map(roleLabel))].join(' · ');
};
