import type { Role } from "./types";
import { toNumber } from "@/lib/checked";

// HRMS domain types — backend agnostic (same shapes can come from MySQL later).

export type AttendanceStatus =
  | "present"
  | "absent"
  | "half_day"
  | "leave"
  | "holiday"
  | "week_off";

export type LeaveType = "casual" | "sick" | "earned" | "unpaid" | "comp_off";
export type LeaveStatus = "pending" | "approved" | "rejected";
export type OfferStatus = "draft" | "sent" | "accepted" | "rejected";
export type SlipStatus = "draft" | "finalised" | "paid";

export interface Designation {
  id: string;
  title: string;
  level: string | null;
  department_id: string | null;
  description: string | null;
  /** Head designation of its team — holders report to nobody inside the team. */
  is_head: boolean;
  /** Fixed reporting rule: holders of this designation report to a holder of this one. */
  reports_to_designation_id: string | null;
  /** Access role granted automatically to anybody placed on this designation. */
  default_role: Role | null;
}

export interface Attendance {
  id: string;
  user_id: string;
  work_date: string;
  status: AttendanceStatus;
  check_in: string | null;
  check_out: string | null;
  notes: string | null;
  /** Set once HR (or the team head) approves the month. */
  approved_at?: string | null;
  approved_by?: string | null;
  /** Checked in after the employee's shift start plus its grace minutes. */
  late?: boolean;
}

export interface LeaveRequest {
  id: string;
  user_id: string;
  leave_type: LeaveType;
  start_date: string;
  end_date: string;
  reason: string | null;
  status: LeaveStatus;
  decided_by: string | null;
  decision_note: string | null;
  created_at: string;
}

export interface PerformanceReview {
  id: string;
  user_id: string;
  period_month: string;
  rating: number;
  goals_met: number | null;
  strengths: string | null;
  improvements: string | null;
  comments: string | null;
  reviewer_id: string | null;
}

export interface SalarySlip {
  details?: import('./salary-details.mjs').SalaryDetails | null;
  id: string;
  user_id: string;
  period_month: string;
  basic: number;
  hra: number;
  allowances: number;
  deductions: number;
  days_paid: number;
  status: SlipStatus;
  notes: string | null;
  /** True once HR has shared the slip with the employee (Hostinger). */
  shared_with_employee?: boolean;
}

export interface OfferLetter {
  id: string;
  candidate_name: string;
  candidate_email: string | null;
  candidate_phone: string | null;
  designation_title: string | null;
  department_id: string | null;
  annual_ctc: number;
  joining_date: string | null;
  status: OfferStatus;
  body: string | null;
  created_at: string;
  /** True once HR has shared the letter to the employee's My HR (Hostinger). */
  shared_with_employee?: boolean;
}

export const ATTENDANCE_STATUSES: { value: AttendanceStatus; label: string }[] = [
  { value: "present", label: "Present" },
  { value: "absent", label: "Absent" },
  { value: "half_day", label: "Half day" },
  { value: "leave", label: "On leave" },
  { value: "holiday", label: "Holiday" },
  { value: "week_off", label: "Week off" },
];

export const LEAVE_TYPES: { value: LeaveType; label: string }[] = [
  { value: "casual", label: "Casual leave" },
  { value: "sick", label: "Sick leave" },
  { value: "earned", label: "Earned leave" },
  { value: "unpaid", label: "Unpaid leave" },
  { value: "comp_off", label: "Comp off" },
];

export const OFFER_STATUSES: { value: OfferStatus; label: string }[] = [
  { value: "draft", label: "Draft" },
  { value: "sent", label: "Sent" },
  { value: "accepted", label: "Accepted" },
  { value: "rejected", label: "Rejected" },
];

export const SLIP_STATUSES: { value: SlipStatus; label: string }[] = [
  { value: "draft", label: "Draft" },
  { value: "finalised", label: "Finalised" },
  { value: "paid", label: "Paid" },
];

export const attendanceLabel = (s: AttendanceStatus) =>
  ATTENDANCE_STATUSES.find((x) => x.value === s)?.label ?? s;
export const leaveTypeLabel = (s: LeaveType) =>
  LEAVE_TYPES.find((x) => x.value === s)?.label ?? s;

export const netPay = (s: Pick<SalarySlip, "basic" | "hra" | "allowances" | "deductions">) =>
  toNumber(s.basic) + toNumber(s.hra) + toNumber(s.allowances) - toNumber(s.deductions);

export const monthStart = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;

export const monthLabel = (iso: string) =>
  new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });

export const inr = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);
