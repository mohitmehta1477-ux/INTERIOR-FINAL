import { socialRequest as request } from "./social";

/** Super Admin bulk removal of HR records. The server checks the role, the typed confirmation and what holds a record back. */
export const HR_ADMIN_KINDS = [["attendance", "Attendance"], ["leaves", "Leave"], ["holidays", "Holidays"], ["reviews", "Reviews"], ["salary_slips", "Salary slips"], ["corrections", "Attendance corrections"], ["documents", "Employee documents"], ["offers", "Offer letters"]] as const;
export type HrAdminKind = (typeof HR_ADMIN_KINDS)[number][0];
export interface HrAdminRecord { id: string; title: string; detail: string; block: string | null; blockText: string | null }
export interface HrAdminResult { deleted: string[]; refused: { id: string; title?: string; reason: string; text?: string }[] }
export const hrAdminApi = {
  data: (kind: HrAdminKind, month: string) => request<{ kind: HrAdminKind; month: string | null; records: HrAdminRecord[] }>("hr-admin-data", month ? { kind, month } : { kind }),
  remove: (kind: HrAdminKind, ids: string[]) => request<HrAdminResult>("hr-admin-delete", { kind, ids, confirm: "DELETE" }),
};
