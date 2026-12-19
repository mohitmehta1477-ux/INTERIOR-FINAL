import { socialRequest as request } from "./social";

/** HRMS policy, leave balances, attendance corrections, salary structures and payroll. Every call is checked again on the server. */
export interface Shift { id: string; name: string; start: string; end: string; graceMinutes: number }
export interface HrPolicy { shifts: Shift[]; weekOffs: number[]; leaveAllowance: Record<string, number>; leaveYearStartMonth: number; lateRule: { every: number; deductDays: number } }
export interface LeaveBalance { type: string; allowed: number; used: number; pending: number; left: number }
export interface AttendanceCorrection { id: string; user_id: string; work_date: string; requested_status: string; requested_check_in: string | null; requested_check_out: string | null; reason: string; status: string; decision_note: string | null; created_at: string | null }
export interface StructureRow { label: string; kind: string; value: number }
export interface SalaryStructure { id: string; name: string; earnings: StructureRow[]; deductions: StructureRow[]; employees?: number }
export interface EmployeePay { user_id: string; structure_id: string | null; monthly_gross: number; shift_id: string | null }
export interface PayrollDays { daysInMonth: number; present: number; workFromHome: number; halfDays: number; paidLeave: number; unpaidLeave: number; holidays: number; weekOffs: number; absent: number; unmarked: number; beforeJoining: number; lates: number; lateDeduction: number; paidDays: number; lossOfPayDays: number }
export interface PayrollRow { userId: string; name: string; employeeCode: string; designation: string; structureId: string | null; structureName: string | null; monthlyGross: number; days: PayrollDays; unapprovedDays: number; pay: { gross: number; deductions: number; net: number } | null; slip: { id: string; status: string } | null }
export interface PayrollPreview { month: string; canFinalise: boolean; policy: HrPolicy; rows: PayrollRow[] }

export const hrApi = {
  policy: () => request<{ policy: HrPolicy; canEdit: boolean; myShift: Shift }>("hr-policy"),
  savePolicy: (policy: HrPolicy) => request<{ policy: HrPolicy }>("save-hr-policy", policy),
  balances: (userId?: string) => request<{ userId: string; year: { from: string; to: string }; balances: LeaveBalance[] }>("leave-balances", userId ? { userId } : {}),
  corrections: async () => (await request<{ corrections: AttendanceCorrection[] }>("attendance-corrections")).corrections,
  requestCorrection: (data: { work_date: string; status: string; check_in: string | null; check_out: string | null; reason: string }) => request<{ id: string }>("request-attendance-correction", data),
  decideCorrection: (data: { id: string; status: "approved" | "rejected"; note: string | null }) => request<{ ok: boolean }>("decide-attendance-correction", data),
  structures: () => request<{ ready: boolean; structures: SalaryStructure[] }>("salary-structures"),
  saveStructure: (data: { id?: string; name: string; earnings: StructureRow[]; deductions: StructureRow[] }) => request<{ id: string }>("save-salary-structure", data),
  deleteStructure: (id: string) => request<{ ok: boolean }>("delete-salary-structure", { id }),
  pay: async () => (await request<{ pay: EmployeePay[] }>("employee-pay")).pay,
  savePay: (data: EmployeePay) => request<{ ok: boolean }>("save-employee-pay", data),
  preview: (month: string) => request<PayrollPreview>("payroll-preview", { month }),
  run: (month: string, userIds: string[]) => request<{ saved: string[]; skipped: { userId: string; name: string; reason: string }[] }>("run-payroll", { month, userIds }),
  finalise: (ids: string[]) => request<{ finalised: number }>("finalise-salary-slips", { ids }),
};
export const LEAVE_NAMES: Record<string, string> = { casual: "Casual", sick: "Sick", earned: "Earned", comp_off: "Comp off" };
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
