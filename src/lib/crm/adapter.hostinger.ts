import type { CrmAdapter } from "./adapter";
import { supabaseAdapter } from "./adapter.supabase";
import { HOSTINGER_PENDING_MESSAGE } from "./backend";
import type { Attendance, Designation, LeaveRequest, OfferLetter, PerformanceReview, SalarySlip } from "./hrms";
import type { EmployeeDocument, Holiday, RefundRequest, WorkLog } from "./extras";
import type { UserPermission } from "./permissions";
import type { Activity, ActivityInput, AuditEntry, CurrentUser, Department, Employee, Lead, Profile, Role, Quotation, Service, Target } from "./types";
import type { QuotationFormValues } from '@/components/crm/QuotationDialog';

/**
 * Hostinger (MySQL) implementation — migrated step by step.
 * Step 1: login, session, staff directory, teams/designations, employee
 * creation and password changes. Every other method reports that the section
 * is still being moved, instead of silently reading the old backend.
 */

async function call<T>(action: string, data?: unknown, extraHeaders?: Record<string, string>): Promise<T> {
  const res = await fetch("/api/hostinger/account", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json", ...extraHeaders },
    body: JSON.stringify(data === undefined ? { action } : { action, data }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw Object.assign(new Error(body.error ?? "Request failed"), { status: res.status });
  }
  return body;
}

type MeResponse = { user: { id: string; profile: Profile | null; roles: Role[]; socialMedia?: boolean; socialManager?: boolean; socialHead?: boolean } };

let meCache: { at: number; value: Promise<CurrentUser | null> } | null = null;
function clearMe() {
  meCache = null;
}

function loadMe(): Promise<CurrentUser | null> {
  if (meCache && Date.now() - meCache.at < 30_000) return meCache.value;
  const value = call<MeResponse>("me")
    .then(({ user }) => {
      const roles = user.roles;
      const isSuperAdmin = roles.includes("super_admin");
      const isSalesHead = roles.includes("sales_head") || roles.includes("team_head");
      const isHr = isSuperAdmin || roles.includes("hr_head") || roles.includes("hr_executive");
      return {
        id: user.id,
        profile: user.profile,
        roles,
        isSuperAdmin,
        isSalesHead,
        isHr,
        canManageTeam: isSuperAdmin || isSalesHead || isHr,
        socialMedia: user.socialMedia === true,
        socialManager: user.socialManager === true,
        socialHead: user.socialHead === true,
      } satisfies CurrentUser;
    })
    .catch((e: Error & { status?: number }) => {
      if (e.status === 401) return null;
      throw e;
    });
  meCache = { at: Date.now(), value };
  value.catch(clearMe);
  return value;
}

const migrated: Partial<CrmAdapter> = {
  async signUp() {
    throw new Error("Only Super Admin or HR can create employee accounts.");
  },
  async signIn({ email, password }) {
    clearMe();
    await call("sign-in", { email, password });
  },
  async signOut() {
    clearMe();
    await call("sign-out").catch(() => undefined);
  },
  async getCurrentUserId() {
    return (await loadMe())?.id ?? null;
  },
  async getCurrentUser() {
    return loadMe();
  },
  async getProfile() {
    return (await loadMe())?.profile ?? null;
  },
  async listMyPermissions() { return (await call<{ permissions: UserPermission[] }>("my-permissions")).permissions; },
  async listPermissions() { return (await call<{ permissions: UserPermission[] }>("permissions")).permissions; },
  async grantPermission(input) { await call("grant-permission", input); },
  async revokePermission(input) { await call("revoke-permission", input); },
  // The first Super Admin login is set up at /hostinger-setup with the private setup code.
  async superAdminExists() {
    return true;
  },
  async listEmployees(): Promise<Employee[]> {
    return (await call<{ team: Employee[] }>("team")).team;
  },
  async listDepartments(): Promise<Department[]> {
    return (await call<{ departments: Department[] }>("departments")).departments;
  },
  async listDesignations(): Promise<Designation[]> {
    return (await call<{ designations: Designation[] }>("designations")).designations;
  },
  async createEmployee(input) {
    await call("create-employee", input);
  },
  async deleteEmployee(userId) {
    await call("delete-employee", { userId });
  },
  async setEmployeePassword(userId, password) {
    await call("set-password", { userId, password });
  },
  async listLeads() { return (await call<{ leads: Lead[] }>("leads")).leads; },
  async createLead(input) { return (await call<{ lead: Lead }>("create-lead", input)).lead; },
  async updateLead(id, changes) { return (await call<{ lead: Lead }>("update-lead", { id, changes })).lead; },
  async deleteLead(id) { await call("delete-lead", { id }); },
  async listActivities(leadId) { return (await call<{ activities: Activity[] }>("activities", leadId ? { leadId } : {})).activities; },
  async logActivity(input) { return (await call<{ activity: Activity }>("log-activity", input)).activity; },
  async listAudit(limit = 200, entityId) { return (await call<{ entries: AuditEntry[] }>("lead-audit", { limit, ...(entityId ? { entityId } : {}) })).entries; },
  async listServices() { return (await call<{ services: Service[] }>('services')).services; },
  async saveService(input) { await call("save-service", input); },
  async deleteService(id) { await call("delete-service", { id }); },
  async createDepartment(input) { await call("save-department", input); },
  async updateDepartment(id, input) { await call("save-department", { id, ...input }); },
  async deleteDepartment(id) { await call("delete-department", { id }); },
  async createDesignation(input) { await call("save-designation", input); },
  async updateDesignation(id, input) { await call("save-designation", { id, ...input }); },
  async deleteDesignation(id) { await call("delete-designation", { id }); },
  async updateEmployee(id, changes) { await call("update-employee", { id, changes }); },
  async setRoles(userId, roles) { await call("set-roles", { userId, roles }); },
  async assignPosition(input) { await call("assign-position", input); },
  async listTargets(month) { return (await call<{ targets: Target[] }>("targets", { month })).targets; },
  async setTarget(input) { await call("set-target", input); },
  async listProjects() {
    const { projects } = await call<{ projects: HostingerProject[] }>("projects");
    return projects.map((p) => ({ id: p.id, parent_project_id: p.parent_project_id, lead_id: p.lead_id, quotation_id: p.quotation_id, name: p.name, customer_name: p.customer_name, customer_email: null, customer_user_id: null, department_id: null, owner_id: null, services: [], total_amount: Number(p.total_amount ?? 0), advance_paid: Number(p.advance_paid ?? 0), status: p.status, start_date: p.start_date, end_date: p.end_date, notify_customer: false, created_at: p.created_at }));
  },
  async listAttendance(month) { return (await call<{ attendance: Attendance[] }>("attendance", { month })).attendance; },
  async markAttendance(input) { await call("mark-attendance", input); },
  async deleteAttendance(id) { await call("delete-attendance", { id }); },
  async punchIn() { await call("punch", { kind: "in" }); },
  async punchOut() { await call("punch", { kind: "out" }); },
  async approveAttendanceMonth(userId, month) { return (await call<{ approved: number }>("approve-attendance", { userId, month })).approved; },
  async attendancePaidDays(userId, month) { return (await call<{ days: number }>("paid-days", { userId, month })).days; },
  async listLeaves() { return (await call<{ leaves: LeaveRequest[] }>("leaves")).leaves; },
  async applyLeave(input) { await call("apply-leave", input); },
  async decideLeave(id, status, note) { await call("decide-leave", { id, status, note }); },
  async cancelLeave(id) { await call("cancel-leave", { id }); },
  async listReviews(month) { return (await call<{ reviews: PerformanceReview[] }>("reviews", { month })).reviews; },
  async saveReview(input) { await call("save-review", input); },
  async listSalarySlips(month) { return (await call<{ slips: SalarySlip[] }>("salary-slips", { month })).slips; },
  async saveSalarySlip(input) { await call("save-salary-slip", input); },
  async deleteSalarySlip(id) { await call("delete-salary-slip", { id }); },
  async listOffers() { return (await call<{ offers: OfferLetter[] }>("offers")).offers; },
  async createOffer(input) { await call("save-offer", input); },
  async updateOffer(id, input) { await call("save-offer", { ...input, id }); },
  async deleteOffer(id) { await call("delete-offer", { id }); },
  async listMyOffers() { return (await call<{ offers: OfferLetter[] }>("my-offers")).offers; },
  async setHrShare(kind, id, shared) { await call("set-hr-share", { kind, id, shared }); },
  async listHolidays() { return (await call<{ holidays: Holiday[] }>("holidays")).holidays; },
  async saveHoliday(input) { await call("save-holiday", input); },
  async deleteHoliday(id) { await call("delete-holiday", { id }); },
  async listWorkLogs(userId) { return (await call<{ logs: WorkLog[] }>("work-logs", userId ? { userId } : {})).logs; },
  async saveWorkLog(input) { await call("save-work-log", input); },
  async deleteWorkLog(id) { await call("delete-work-log", { id }); },
  async listRefundRequests() { return (await call<{ refunds: RefundRequest[] }>("refunds")).refunds; },
  async createRefundRequest(input) { await call("create-refund", input); },
  async decideRefundRequest(id, status, note, reference) { await call("decide-refund", { id, status, note, reference: reference ?? null }); },
  async listEmployeeDocuments(userId) { return (await call<{ documents: EmployeeDocument[] }>("employee-documents", userId ? { userId } : {})).documents; },
  async uploadEmployeeDocument({ user_id, title, doc_type, file }) {
    const buf = new Uint8Array(await file.arrayBuffer()); let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    await call("upload-employee-document", { user_id, title, doc_type, fileName: file.name, mime: file.type, data: btoa(bin) }, { "x-crm-upload": "employee-document" });
  },
  // Private files never get a public link; the signed-in server session streams the bytes into a local browser link.
  async employeeDocumentUrl(storagePath) {
    const { file } = await call<{ file: { name: string; mime: string; data: string } }>("employee-document-file", { id: storagePath });
    const bytes = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: file.mime }));
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return url;
  },
  async deleteEmployeeDocument(id) { await call("delete-employee-document", { id }); },
  async listQuotations() { return (await call<{ quotations: Quotation[] }>('quotations')).quotations; },
};

const pending = async (): Promise<never> => {
  throw new Error(HOSTINGER_PENDING_MESSAGE);
};

/**
 * The Cloud adapter only gives the proxy the full list of operations; none of its methods
 * run here. Every read returns the migrated Hostinger method or the "still being moved" stub.
 */
export const hostingerAdapter: CrmAdapter = new Proxy(supabaseAdapter, {
  get(_cloud, key) {
    return key in migrated ? Reflect.get(migrated, key) : pending;
  },
});

/** One-time Super Admin login setup (needs the private setup code from Hostinger settings). */
export async function setupHostingerSuperAdmin(input: {
  setupToken: string;
  email: string;
  password: string;
}) {
  await call("setup-admin", input);
}

export async function logHostingerFollowUp(input: ActivityInput, nextFollowUp: string | null) {
  return (await call<{ activity: Activity }>("log-activity", { ...input, nextFollowUp })).activity;
}

export async function hostingerEmailStatus() {
  return call<{ configured: boolean }>('email-status');
}
export async function hostingerLeadNotifications() {
  return (await call<{ notifications: { id: string; title: string; body: string | null }[] }>('lead-notifications')).notifications;
}
export async function downloadHostingerLeadFile(fileId: string) {
  const { file } = await call<{ file: { name: string; mime: string; data: string } }>('lead-file', { fileId });
  const bytes = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: file.mime }));
  const a = document.createElement('a'); a.href = url; a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type HostingerQuotation = Quotation & { review_status: string | null; gst_required: boolean; discount_required: boolean; parts_count: number; payment_schedule: { stage: string; amount: number }[] | null };
export async function listHostingerQuotations() { return (await call<{ quotations: HostingerQuotation[] }>('quotations')).quotations; }
export async function hostingerQuotationSettings() { return call<{ ratePerSqft: number; serviceDeliverables: Record<string,string[]> }>('quotation-settings'); }
export async function saveHostingerQuotation(leadId: string, values: QuotationFormValues) { return (await call<{ quotation: HostingerQuotation }>('save-quotation-draft', { ...values, leadId, mode: 'draft' })).quotation; }
export async function requestHostingerQuotationReview(quotationId: string) { return call<{ status: string }>('request-quotation-review', { quotationId }); }
export async function decideHostingerQuotationReview(quotationId: string, decision: 'approve' | 'reject') { return call<{ status: string }>('decide-quotation-review', { quotationId, decision }); }
export async function sendHostingerQuotation(quotationId: string) { return call<{ status: string; url: string; emailQueued: boolean }>('send-quotation', { quotationId }); }

export type HostingerPayment = { id:string; quotation_id:string; customer_name:string; customer_email:string | null; amount:string; method:string; purpose:string; status:string; assigned_to:string | null; confirmed_by:string | null; customer_note:string | null; notes:string | null; project_id:string | null; created_at:string; confirmed_at:string | null; public_token:string | null; submitted_at:string | null; has_proof:boolean };
export async function createHostingerPaymentLink(quotationId:string,stageId?:string) { return call<{ requestId:string;url:string;emailQueued:boolean }>('payment-link',{ quotationId,...(stageId ? { stageId }:{}) }); }
export async function listHostingerPayments() { return (await call<{ payments:HostingerPayment[] }>('payments')).payments; }
/** Super Admin only; the server refuses every other role. */
export async function deleteHostingerPayment(requestId:string) { return call<{ ok:true }>('delete-payment',{ requestId }); }
export async function assignHostingerPayment(requestId:string,assignedTo:string | null) { return call('assign-payment',{ requestId,assignedTo }); }
export type HostingerCustomerAccess = { invited:boolean; ready?:boolean; reason?:string };
export async function decideHostingerPayment(requestId:string,decision:'confirm' | 'reject',notes:string | null) { return call<{ status:string;projectId?:string;customerAccess?:HostingerCustomerAccess }>('decide-payment',{ requestId,decision,notes }); }
export async function downloadHostingerPaymentProof(requestId:string) {
 const { file } = await call<{ file:{ name:string;mime:string;data:string } }>('payment-proof',{ requestId });
 const bytes = Uint8Array.from(atob(file.data),(c) => c.charCodeAt(0));
 const url = URL.createObjectURL(new Blob([bytes],{ type:file.mime }));
 const a = document.createElement('a'); a.href=url; a.download=file.name; a.click();
 setTimeout(() => URL.revokeObjectURL(url),1000);
}

export type HostingerProject = { id:string; name:string; status:string; customer_name:string | null; lead_id:string; quotation_id:string | null; parent_project_id:string | null; kind:'design' | 'execution'; department_name:string | null; owner_name:string | null; awaiting_construction_head:boolean; start_date:string | null; end_date:string | null; created_at:string; updated_at:string; pending_stages:number; paid_stages:number; total_amount?:string; advance_paid?:string };
export type HostingerProjectDetail = { canSeeMoney:boolean; project:HostingerProject; stages:{ id:string; stage:string; status:string; due_date:string | null; paid_at:string | null; amount?:string }[]; members:{ id:string; full_name:string | null; phone:string | null; role_note:string | null }[]; linked:HostingerProject[] };
export async function listHostingerProjects() { return call<{ canSeeMoney:boolean; projects:HostingerProject[] }>('projects'); }
export async function readHostingerProject(projectId:string) { return call<HostingerProjectDetail>('project',{ projectId }); }
/** Super Admin only; the server refuses every other role. */
export async function deleteHostingerProject(projectId:string) { return call<{ ok:true }>('delete-project',{ projectId }); }

export type HostingerTask = { id:string; title:string; description:string | null; deliverable:string | null; status:string; startDate:string | null; dueDate:string | null; fileName:string | null; logs:{ id:string; date:string; note:string; author:string | null }[] };
export async function listHostingerTasks(projectId:string) { return call<{ canManage:boolean; projectStart:string | null; projectEnd:string | null; tasks:HostingerTask[] }>('tasks',{ projectId }); }
export async function createHostingerTask(input:{ projectId:string; title:string; startDate:string; dueDate:string }) { return call<{ id:string }>('create-task',input); }
export async function setHostingerTaskStatus(taskId:string,status:'todo' | 'in_progress') { return call('task-status',{ taskId,status }); }
export async function addHostingerTaskLog(taskId:string,date:string,note:string) { return call('task-log',{ taskId,date,note }); }
export async function completeHostingerTask(taskId:string,file:File) {
  const buf = new Uint8Array(await file.arrayBuffer()); let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i,i + 0x8000));
  return call('complete-task',{ taskId,file:{ name:file.name,type:file.type,dataBase64:btoa(bin) } },{ 'x-crm-upload':'task' });
}
export async function downloadHostingerTaskFile(taskId:string) {
  const { file } = await call<{ file:{ name:string; mime:string; data:string } }>('task-file',{ taskId });
  const bytes = Uint8Array.from(atob(file.data),(c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes],{ type:file.mime }));
  const a = document.createElement('a'); a.href = url; a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(url),1000);
}
export async function hostingerDatePermission(projectId:string) { return call<{ allowed:boolean; isExecution:boolean }>('project-date-permission',{ projectId }); }
export async function setHostingerProjectDates(projectId:string,endDate:string,startDate?:string) { return call('set-project-dates',{ projectId,endDate,...(startDate ? { startDate }:{}) }); }
export type HostingerHandover = { id:string; kind:string; note:string | null; fileName:string; status:string; customerNote:string | null; decidedAt:string | null; createdAt:string; reviewToken:string | null; linkExpiresAt:string | null };
export async function listHostingerHandovers(projectId:string) { return call<{ canSend:boolean; isExecution:boolean; checks:Record<string,boolean> | null; handovers:HostingerHandover[] }>('handovers',{ projectId }); }
export async function sendHostingerHandover(projectId:string,file:File,note?:string) {
  const buf = new Uint8Array(await file.arrayBuffer()); let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i,i + 0x8000));
  return call<{ id:string; url:string }>('send-handover',{ projectId,...(note ? { note }:{}),file:{ name:file.name,type:file.type,dataBase64:btoa(bin) } },{ 'x-crm-upload':'handover' });
}
export function saveBase64File(file:{ name:string; mime:string; data:string }) {
  const bytes = Uint8Array.from(atob(file.data),(c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes],{ type:file.mime }));
  const a = document.createElement('a'); a.href = url; a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(url),1000);
}
export async function downloadHostingerHandover(handoverId:string) { saveBase64File((await call<{ file:{ name:string; mime:string; data:string } }>('handover-file',{ handoverId })).file); }
export async function hostingerSiteEngineers(projectId:string) { return call<{ canAssign:boolean; engineers:{ id:string; full_name:string | null }[] }>('site-engineers',{ projectId }); }
export async function assignHostingerSiteEngineer(projectId:string,engineerId:string) { return call('assign-site-engineer',{ projectId,engineerId }); }

export type HostingerVendor = { id:string; name:string; email:string | null; phone:string; address:string; pincode:string; active:boolean };
export type HostingerVendorOpportunity = { projectId:string; projectName:string; customerName:string; pincode:string; selected:boolean; items:{ index:number; name:string; description:string; quantity:number | string; unit:string }[]; bid:{ rates:string[]; total:string; submitted_at:string } | null };
export type HostingerVendorBid = { id:string; vendorId:string; name:string; phone:string; active:boolean; rates:string[]; total:string; submittedAt:string };
export async function listHostingerVendors() { return (await call<{ vendors:HostingerVendor[] }>('vendors')).vendors; }
export async function createHostingerVendor(data:{ name:string; email:string; phone:string; address:string; pincode:string; password:string }) { return call('create-vendor', data); }
export async function setHostingerVendorActive(vendorId:string, active:boolean) { return call('set-vendor-active', { vendorId, active }); }
export async function listHostingerVendorOpportunities() { return (await call<{ opportunities:HostingerVendorOpportunity[] }>('vendor-opportunities')).opportunities; }
export async function submitHostingerVendorBid(projectId:string, rates:string[]) { return call('submit-vendor-bid', { projectId, rates }); }
export async function hostingerVendorBids(projectId:string) { return call<{ canView:boolean; canSelect:boolean; selectedVendorId:string | null; bids:HostingerVendorBid[] }>('vendor-bids', { projectId }); }
export async function selectHostingerVendor(projectId:string, vendorId:string) { return call('select-vendor', { projectId, vendorId }); }

export type HostingerDateRequest = { id:string; oldDate:string | null; newDate:string; reason:string | null; status:string; decidedAt:string | null; createdAt:string; reviewToken:string | null };
export async function listHostingerDateRequests(projectId:string) { return call<{ canRequest:boolean; requests:HostingerDateRequest[] }>('date-requests', { projectId }); }
export async function requestHostingerDateChange(projectId:string, newDate:string, reason:string) { return call<{ id:string; url:string }>('request-date-change', { projectId, newDate, reason }); }
export type HostingerCustomerProject = { id:string; name:string; status:string; kind:string; startDate:string | null; endDate:string | null; total:string; advance:string };
export type HostingerCustomerDetail = {
  project:HostingerCustomerProject;
  team:{ id:string; name:string | null; phone:string | null; designation:string | null }[];
  stages:{ id:string; name:string; amount:string; status:string; dueDate:string | null; paidAt:string | null }[];
  quotations:{ id:string; number:string; purpose:string | null; status:string; total:string }[];
  tasks:{ id:string; title:string; status:string; startDate:string | null; dueDate:string | null; fileName:string | null }[];
  handovers:{ id:string; kind:string; note:string | null; fileName:string; status:string; customerNote:string | null; createdAt:string; available:boolean }[];
  updates:{ id:string; title:string; body:string | null; createdAt:string }[];
};
export async function listHostingerCustomerProjects() { return (await call<{ projects:HostingerCustomerProject[] }>('customer-projects')).projects; }
export async function readHostingerCustomerProject(projectId:string) { return call<HostingerCustomerDetail>('customer-project',{ projectId }); }
export async function downloadHostingerCustomerDocument(projectId:string,id:string,kind:'task' | 'handover') { saveBase64File((await call<{ file:{ name:string; mime:string; data:string } }>('customer-document',{ projectId,id,kind })).file); }
export async function claimHostingerCustomerInvite(token:string,password:string) { return call('claim-customer-invite',{ token,password }); }
export async function inviteHostingerProjectCustomer(input:{ projectId?:string; requestId?:string }) { return call<{ invited:boolean; ready?:boolean; reason?:string }>('invite-project-customer',{ ...(input.projectId ? { projectId:input.projectId }:{}), ...(input.requestId ? { requestId:input.requestId }:{}) }); }

export type HostingerNotification = { id: string; title: string; body: string | null; link: string | null; is_read: boolean; created_at: string };
export async function listHostingerNotifications() { return (await call<{ notifications: HostingerNotification[] }>("notifications")).notifications; }
export async function markHostingerNotificationsRead(id?: string) { await call("read-notifications", id ? { id } : {}); }
/** Personal numbers for HR/Super Admin only; the server refuses everyone else. */
export async function listHostingerEmployeeContacts() { return (await call<{ employees: { id: string; personalPhone: string | null }[] }>("employees")).employees; }
/** Always succeeds for a well-formed email so the form never reveals whether an account exists. */
export async function requestHostingerPasswordReset(email: string) { await call("request-password-reset", { email }); }
export async function completeHostingerPasswordReset(token: string, password: string) { await call("complete-password-reset", { token, password }); }
