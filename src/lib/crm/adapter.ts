import type { PermAction, PermModule, UserPermission } from "./permissions";
import type {
  EmployeeDocument,
  Holiday,
  RefundRequest,
  RefundStatus,
  WorkLog,
} from "./extras";
import type {

  Attendance,
  Designation,
  LeaveRequest,
  LeaveStatus,
  OfferLetter,
  PerformanceReview,
  SalarySlip,
} from "./hrms";
import type {
  Activity,
  ActivityInput,
  AuditEntry,
  CurrentUser,
  Department,
  Employee,
  Lead,
  LeadInput,
  ProjectRecord,
  Profile,
  Quotation,
  Role,
  Service,
  Target,
} from "./types";

/**
 * Shared data-access contract for the adapter-backed CRM screens.
 *
 * Some features use server functions and dedicated auth/storage integrations
 * outside this interface. A MySQL migration must port those paths and their
 * authorization rules too; replacing this adapter alone is not sufficient.
 */
export interface CrmAdapter {
  // Auth
  signUp(input: {
    email: string;
    password: string;
    fullName: string;
    company: string;
  }): Promise<{ needsEmailConfirmation: boolean }>;
  signIn(input: { email: string; password: string }): Promise<void>;
  signOut(): Promise<void>;
  getCurrentUserId(): Promise<string | null>;

  // Identity + permissions
  getCurrentUser(): Promise<CurrentUser | null>;
  getProfile(): Promise<Profile | null>;

  // Granular permissions (module × action, optionally time-limited)
  /** Permissions of the signed-in user. */
  listMyPermissions(): Promise<UserPermission[]>;
  /** Permissions of everyone the viewer is allowed to see/manage. */
  listPermissions(): Promise<UserPermission[]>;
  grantPermission(input: {
    user_id: string;
    module: PermModule;
    action: PermAction;
    expires_at: string | null;
    note: string | null;
  }): Promise<void>;
  revokePermission(input: {
    user_id: string;
    module: PermModule;
    action: PermAction;
  }): Promise<void>;


  // Bootstrap
  superAdminExists(): Promise<boolean>;

  // Org
  listDepartments(): Promise<Department[]>;
  createDepartment(input: {
    name: string;
    description: string | null;
    head_id: string | null;
  }): Promise<void>;
  updateDepartment(
    id: string,
    input: { name?: string; description?: string | null; head_id?: string | null },
  ): Promise<void>;
  deleteDepartment(id: string): Promise<void>;

  // Employee accounts (super admin only)
  createEmployee(input: {
    email: string;
    password: string;
    fullName: string;
    /** Team. The reporting head is derived from Team + Designation. */
    departmentId: string | null;
    designationId: string | null;
    employeeCode: string | null;
    /** Professional number shared on team and customer contact displays. */
    phone: string;
    personalPhone: string;
  }): Promise<void>;
  /** Super admin moves someone to another team/designation; hierarchy recalculates. */
  assignPosition(input: {
    userId: string;
    departmentId: string | null;
    designationId: string | null;
  }): Promise<void>;
  deleteEmployee(userId: string): Promise<void>;
  setEmployeePassword(userId: string, password: string): Promise<void>;
  listEmployees(): Promise<Employee[]>;
  updateEmployee(id: string, input: Partial<Profile>): Promise<void>;
  setRoles(userId: string, roles: Role[]): Promise<void>;

  // Leads
  listLeads(): Promise<Lead[]>;
  createLead(input: LeadInput): Promise<Lead>;
  updateLead(id: string, input: Partial<LeadInput>): Promise<Lead>;
  deleteLead(id: string): Promise<void>;

  // Activity tracking
  listActivities(leadId?: string): Promise<Activity[]>;
  logActivity(input: ActivityInput): Promise<Activity>;

  // Audit trail
  listAudit(limit?: number, entityId?: string): Promise<AuditEntry[]>;

  // Performance
  listTargets(month: string): Promise<Target[]>;
  setTarget(input: {
    user_id: string;
    period_month: string;
    revenue_target: number;
    lead_target: number;
  }): Promise<void>;

  // Services / quotations / projects
  listServices(): Promise<Service[]>;
  saveService(input: {
    id?: string;
    name: string;
    department_id: string | null;
    default_amount: number;
    is_active: boolean;
  }): Promise<void>;
  deleteService(id: string): Promise<void>;
  listQuotations(): Promise<Quotation[]>;
  listProjects(): Promise<ProjectRecord[]>;

  // HRMS — designations
  listDesignations(): Promise<Designation[]>;
  createDesignation(input: Omit<Designation, "id">): Promise<void>;
  updateDesignation(id: string, input: Partial<Omit<Designation, "id">>): Promise<void>;
  deleteDesignation(id: string): Promise<void>;

  // HRMS — attendance
  listAttendance(month: string): Promise<Attendance[]>;
  markAttendance(
    input: Omit<Attendance, "id" | "approved_at" | "approved_by" | "late">,
  ): Promise<void>;
  deleteAttendance(id: string): Promise<void>;
  /** Self check in / check out for today. */
  punchIn(): Promise<void>;
  punchOut(): Promise<void>;
  /** Approves a whole month of attendance for one employee. Returns rows approved. */
  approveAttendanceMonth(userId: string, month: string): Promise<number>;
  /** Approved paid days of an employee in a month (full day 1, half day 0.5). */
  attendancePaidDays(userId: string, month: string): Promise<number>;

  // HRMS — leave
  listLeaves(): Promise<LeaveRequest[]>;
  applyLeave(input: {
    leave_type: string;
    start_date: string;
    end_date: string;
    reason: string | null;
  }): Promise<void>;
  decideLeave(id: string, status: LeaveStatus, note: string | null): Promise<void>;
  cancelLeave(id: string): Promise<void>;

  // HRMS — performance reviews
  listReviews(month: string): Promise<PerformanceReview[]>;
  saveReview(input: Omit<PerformanceReview, "id" | "reviewer_id">): Promise<void>;

  // HRMS — salary slips
  listSalarySlips(month: string): Promise<SalarySlip[]>;
  saveSalarySlip(input: Omit<SalarySlip, "id">): Promise<void>;
  deleteSalarySlip(id: string): Promise<void>;

  // HRMS — offer letters
  listOffers(): Promise<OfferLetter[]>;
  createOffer(input: Omit<OfferLetter, "id" | "created_at">): Promise<void>;
  updateOffer(id: string, input: Partial<OfferLetter>): Promise<void>;
  deleteOffer(id: string): Promise<void>;
  /** Offer letters HR shared with the signed-in employee. */
  listMyOffers(): Promise<OfferLetter[]>;
  /** HR shares or hides a salary slip / offer letter in the employee's My HR. */
  setHrShare(kind: "salary" | "offer", id: string, shared: boolean): Promise<void>;

  // Holiday calendar
  listHolidays(): Promise<Holiday[]>;
  saveHoliday(input: {
    id?: string;
    holiday_date: string;
    title: string;
    description: string | null;
  }): Promise<void>;
  deleteHoliday(id: string): Promise<void>;

  // Daily work logs
  listWorkLogs(userId?: string): Promise<WorkLog[]>;
  saveWorkLog(input: {
    log_date: string;
    project_id: string | null;
    hours: number | null;
    summary: string;
  }): Promise<void>;
  deleteWorkLog(id: string): Promise<void>;

  // Refunds / cancellations
  listRefundRequests(): Promise<RefundRequest[]>;
  createRefundRequest(input: {
    project_id: string | null;
    payment_request_id: string | null;
    amount: number;
    reason: string | null;
  }): Promise<void>;
  decideRefundRequest(
    id: string,
    status: RefundStatus,
    note: string | null,
    reference?: string | null,
  ): Promise<void>;

  // Employee document locker
  listEmployeeDocuments(userId?: string): Promise<EmployeeDocument[]>;
  uploadEmployeeDocument(input: {
    user_id: string;
    title: string;
    doc_type: string;
    file: File;
  }): Promise<void>;
  employeeDocumentUrl(storagePath: string): Promise<string>;
  deleteEmployeeDocument(id: string, storagePath: string): Promise<void>;
}
