import { supabase } from "@/integrations/supabase/client";
import type { CrmAdapter } from "./adapter";
import type { EmployeeDocument, Holiday, RefundRequest, WorkLog } from "./extras";
import type { ProjectRecord, Quotation, Service } from "./types";
import { ATTENDANCE_STATUS_VALUES, LEAVE_STATUS_VALUES, LEAVE_TYPE_VALUES, OFFER_STATUS_VALUES, REFUND_STATUS_VALUES, SLIP_STATUS_VALUES, hasOption, projectRecordOf } from "./row-shapes";
import { quotationItemsOf } from "@/lib/json-shapes";
import { toNumber } from "@/lib/checked";
import { requireUserId, notify } from "@/lib/crm/adapter.supabase.helpers";

/** The HR, holiday, work-log, refund and document half of the Cloud adapter. */
export const supabaseHrAdapter = {
  // ---------- HRMS ----------
  async listServices(): Promise<Service[]> {
    const { data, error } = await supabase
      .from("services")
      .select("id, name, department_id, default_amount, is_active")
      .order("name");
    if (error) throw new Error(error.message);
    return (data ?? []);
  },

  async saveService(input): Promise<void> {
    const row = {
      name: input.name,
      department_id: input.department_id,
      default_amount: input.default_amount,
      is_active: input.is_active,
    };
    const { error } = input.id
      ? await supabase.from("services").update(row).eq("id", input.id)
      : await supabase.from("services").insert(row);
    if (error) throw new Error(error.message);
  },

  async deleteService(id: string): Promise<void> {
    const { error } = await supabase.from("services").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },

  async listQuotations(): Promise<Quotation[]> {
    const { data, error } = await supabase
      .from("quotations")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => ({ ...row, items: quotationItemsOf(row.items) }));
  },

  async listProjects(): Promise<ProjectRecord[]> {
    const { data, error } = await supabase.rpc("list_visible_projects");
    if (error) throw new Error(error.message);
    return (data ?? []).map(projectRecordOf);
  },

  async listDesignations() {
    const { data, error } = await supabase
      .from("designations")
      .select(
        "id, title, level, department_id, description, is_head, reports_to_designation_id, default_role",
      )
      .order("title");
    if (error) throw new Error(error.message);
    return (data ?? []);
  },

  async createDesignation(input) {
    const { error } = await supabase
      .from("designations")
      .insert(input);
    if (error) throw new Error(error.message);
  },

  async updateDesignation(id, input) {
    const { error } = await supabase
      .from("designations")
      .update(input)
      .eq("id", id);
    if (error) throw new Error(error.message);
  },

  async deleteDesignation(id) {
    const { error } = await supabase.from("designations").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },

  async listAttendance(month) {
    const end = new Date(`${month}T00:00:00`);
    end.setMonth(end.getMonth() + 1);
    const { data, error } = await supabase
      .from("attendance")
      .select(
        "id, user_id, work_date, status, check_in, check_out, notes, approved_at, approved_by",
      )
      .gte("work_date", month)
      .lt("work_date", end.toISOString().slice(0, 10))
      .order("work_date", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).filter(hasOption("status", ATTENDANCE_STATUS_VALUES));
  },

  async markAttendance(input) {
    const userId = await requireUserId();
    const { error } = await supabase
      .from("attendance")
      .upsert({ ...input, marked_by: userId }, { onConflict: "user_id,work_date" });
    if (error) throw new Error(error.message);
  },

  async deleteAttendance(id) {
    const { error } = await supabase.from("attendance").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },

  async punchIn() {
    const userId = await requireUserId();
    const today = new Date().toISOString().slice(0, 10);
    const now = new Date().toTimeString().slice(0, 5);
    const { data: existing } = await supabase
      .from("attendance")
      .select("id, check_in")
      .eq("user_id", userId)
      .eq("work_date", today)
      .maybeSingle();
    if (existing?.check_in) throw new Error("You already checked in today.");
    const { error } = await supabase.from("attendance").upsert(
      {
        user_id: userId,
        work_date: today,
        status: "present",
        check_in: now,
        marked_by: userId,
      },
      { onConflict: "user_id,work_date" },
    );
    if (error) throw new Error(error.message);
  },

  async punchOut() {
    const userId = await requireUserId();
    const today = new Date().toISOString().slice(0, 10);
    const now = new Date().toTimeString().slice(0, 5);
    const { data: existing } = await supabase
      .from("attendance")
      .select("id, check_in, approved_at")
      .eq("user_id", userId)
      .eq("work_date", today)
      .maybeSingle();
    if (!existing?.check_in) throw new Error("Please check in first.");
    if (existing.approved_at) throw new Error("Today is already approved.");
    const { error } = await supabase
      .from("attendance")
      .update({ check_out: now })
      .eq("id", existing.id);
    if (error) throw new Error(error.message);
  },

  async approveAttendanceMonth(userId, month) {
    const { data, error } = await supabase.rpc("approve_attendance_month", { _user: userId, _month: month });
    if (error) throw new Error(error.message);
    return toNumber(data ?? 0);
  },

  async attendancePaidDays(userId, month) {
    const { data, error } = await supabase.rpc("attendance_paid_days", { _user: userId, _month: month });
    if (error) throw new Error(error.message);
    return toNumber(data ?? 0);
  },

  async listLeaves() {
    const { data, error } = await supabase
      .from("leave_requests")
      .select(
        "id, user_id, leave_type, start_date, end_date, reason, status, decided_by, decision_note, created_at",
      )
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).filter(hasOption("leave_type", LEAVE_TYPE_VALUES)).filter(hasOption("status", LEAVE_STATUS_VALUES));
  },

  async applyLeave(input) {
    const userId = await requireUserId();
    const { error } = await supabase
      .from("leave_requests")
      .insert({ ...input, user_id: userId, status: "pending" });
    if (error) throw new Error(error.message);
    notify({
      title: "New leave request",
      lines: [
        `Leave type: ${input.leave_type}`,
        `From ${input.start_date} to ${input.end_date}`,
        input.reason ? `Reason: ${input.reason}` : "No reason given",
      ],
      toSuperAdmins: true,
    });
  },

  async decideLeave(id, status, note) {
    const userId = await requireUserId();
    const { error } = await supabase
      .from("leave_requests")
      .update({
        status,
        decision_note: note,
        decided_by: userId,
        decided_at: new Date().toISOString(),
      })
      .eq("id", id);
    if (error) throw new Error(error.message);
    const { data: row } = await supabase
      .from("leave_requests")
      .select("user_id, start_date, end_date")
      .eq("id", id)
      .maybeSingle();
    if (row?.user_id) {
      notify({
        title: `Leave request ${status}`,
        lines: [
          `Your leave from ${row.start_date} to ${row.end_date} was ${status}.`,
          note ? `Note: ${note}` : "No note added.",
        ],
        userIds: [row.user_id],
      });
    }
  },

  async cancelLeave(id) {
    const { error } = await supabase.from("leave_requests").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },

  async listReviews(month) {
    const { data, error } = await supabase
      .from("performance_reviews")
      .select(
        "id, user_id, period_month, rating, goals_met, strengths, improvements, comments, reviewer_id",
      )
      .eq("period_month", month);
    if (error) throw new Error(error.message);
    return (data ?? []);
  },

  async saveReview(input) {
    const userId = await requireUserId();
    const { error } = await supabase
      .from("performance_reviews")
      .upsert({ ...input, reviewer_id: userId }, { onConflict: "user_id,period_month" });
    if (error) throw new Error(error.message);
    notify({
      title: `Performance review updated — ${input.period_month}`,
      lines: ["Your performance review has been updated in the CRM."],
      userIds: [input.user_id],
    });
  },

  async listSalarySlips(month) {
    const { data, error } = await supabase
      .from("salary_slips")
      .select(
        "id, user_id, period_month, basic, hra, allowances, deductions, days_paid, status, notes",
      )
      .eq("period_month", month);
    if (error) throw new Error(error.message);
    return (data ?? []).filter(hasOption("status", SLIP_STATUS_VALUES));
  },

  async saveSalarySlip(input) {
    const userId = await requireUserId();
    const { details: _hostingerDetails, shared_with_employee: _shared, ...legacyInput } = input;
    const { error } = await supabase
      .from("salary_slips")
      .upsert({ ...legacyInput, created_by: userId }, { onConflict: "user_id,period_month" });
    if (error) throw new Error(error.message);
    notify({
      title: `Salary slip published — ${input.period_month}`,
      lines: ["Your salary slip is now available in the CRM."],
      userIds: [input.user_id],
    });
  },

  async deleteSalarySlip(id) {
    const { error } = await supabase.from("salary_slips").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },

  async listOffers() {
    const { data, error } = await supabase
      .from("offer_letters")
      .select(
        "id, candidate_name, candidate_email, candidate_phone, designation_title, department_id, annual_ctc, joining_date, status, body, created_at",
      )
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).filter(hasOption("status", OFFER_STATUS_VALUES));
  },

  async createOffer(input) {
    const userId = await requireUserId();
    const { shared_with_employee: _shared, ...row } = input;
    const { error } = await supabase
      .from("offer_letters")
      .insert({ ...row, created_by: userId });
    if (error) throw new Error(error.message);
    if (input.candidate_email) {
      notify({
        title: `Offer letter — ${input.designation_title ?? "Interior Home Expert"}`,
        lines: [
          `Hello ${input.candidate_name}, we are pleased to share your offer.`,
          input.annual_ctc ? `Annual CTC: ${input.annual_ctc}` : "",
          input.joining_date ? `Joining date: ${input.joining_date}` : "",
        ].filter(Boolean),
        emails: [input.candidate_email],
      });
    }
  },

  async updateOffer(id, input) {
    const { shared_with_employee: _shared, ...row } = input;
    const { error } = await supabase.from("offer_letters").update(row).eq("id", id);
    if (error) throw new Error(error.message);
  },

  async deleteOffer(id) {
    const { error } = await supabase.from("offer_letters").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },

  async listMyOffers() {
    return [];
  },

  async setHrShare() {
    throw new Error("Sharing with employees is available on the Hostinger deployment.");
  },

  // ---------- Holiday calendar ----------
  async listHolidays(): Promise<Holiday[]> {
    const { data, error } = await supabase
      .from("holidays")
      .select("id, holiday_date, title, description")
      .order("holiday_date");
    if (error) throw new Error(error.message);
    return (data ?? []);
  },

  async saveHoliday(input): Promise<void> {
    const userId = await requireUserId();
    const row = {
      holiday_date: input.holiday_date,
      title: input.title,
      description: input.description,
    };
    const { error } = input.id
      ? await supabase.from("holidays").update(row).eq("id", input.id)
      : await supabase.from("holidays").insert({ ...row, created_by: userId });
    if (error) throw new Error(error.message);
  },

  async deleteHoliday(id: string): Promise<void> {
    const { error } = await supabase.from("holidays").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },

  // ---------- Daily work logs ----------
  async listWorkLogs(userId?: string): Promise<WorkLog[]> {
    let q = supabase
      .from("work_logs")
      .select("id, user_id, project_id, log_date, hours, summary, created_at")
      .order("log_date", { ascending: false })
      .limit(300);
    if (userId) q = q.eq("user_id", userId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data ?? []);
  },

  async saveWorkLog(input): Promise<void> {
    const userId = await requireUserId();
    const { error } = await supabase.from("work_logs").insert({ ...input, user_id: userId });
    if (error) throw new Error(error.message);
  },

  async deleteWorkLog(id: string): Promise<void> {
    const { error } = await supabase.from("work_logs").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },

  // ---------- Refunds / cancellations ----------
  async listRefundRequests(): Promise<RefundRequest[]> {
    const { data, error } = await supabase
      .from("refund_requests")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(300);
    if (error) throw new Error(error.message);
    return (data ?? []).filter(hasOption("status", REFUND_STATUS_VALUES));
  },

  async createRefundRequest(input): Promise<void> {
    const userId = await requireUserId();
    const { error } = await supabase
      .from("refund_requests")
      .insert({ ...input, requested_by: userId, status: "pending" });
    if (error) throw new Error(error.message);
    notify({
      title: "Refund request raised",
      lines: [
        `Amount: ${input.amount}`,
        input.reason ? `Reason: ${input.reason}` : "No reason given",
      ],
      toSuperAdmins: true,
    });
  },

  async decideRefundRequest(id, status, note, reference): Promise<void> {
    const userId = await requireUserId();
    const { error } = await supabase
      .from("refund_requests")
      .update({
        status,
        decision_note: note,
        reference: reference ?? null,
        decided_by: userId,
        decided_at: new Date().toISOString(),
        processed_at: status === "processed" ? new Date().toISOString() : null,
      })
      .eq("id", id);
    if (error) throw new Error(error.message);
    const { data: row } = await supabase
      .from("refund_requests")
      .select("requested_by, amount")
      .eq("id", id)
      .maybeSingle();
    if (row?.requested_by) {
      notify({
        title: `Refund request ${status}`,
        lines: [`Refund of ${row.amount} was ${status}.`, note ? `Note: ${note}` : ""].filter(
          Boolean,
        ),
        userIds: [row.requested_by],
      });
    }
  },

  // ---------- Employee document locker ----------
  async listEmployeeDocuments(userId?: string): Promise<EmployeeDocument[]> {
    let q = supabase
      .from("employee_documents")
      .select("id, user_id, title, doc_type, storage_path, file_name, size_bytes, created_at")
      .order("created_at", { ascending: false });
    if (userId) q = q.eq("user_id", userId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data ?? []);
  },

  async uploadEmployeeDocument({ user_id, title, doc_type, file }): Promise<void> {
    const uploader = await requireUserId();
    const safe = file.name.replace(/[^\w.-]+/g, "_");
    const path = `${user_id}/${crypto.randomUUID()}-${safe}`;
    const { error: upErr } = await supabase.storage
      .from("employee-docs")
      .upload(path, file, { contentType: file.type || "application/octet-stream" });
    if (upErr) throw new Error(upErr.message);
    const { error } = await supabase.from("employee_documents").insert({
      user_id,
      title,
      doc_type,
      storage_path: path,
      file_name: file.name,
      content_type: file.type || null,
      size_bytes: file.size,
      uploaded_by: uploader,
    });
    if (error) throw new Error(error.message);
  },

  async employeeDocumentUrl(storagePath: string): Promise<string> {
    const { data, error } = await supabase.storage
      .from("employee-docs")
      .createSignedUrl(storagePath, 300);
    if (error || !data?.signedUrl) throw new Error(error?.message ?? "Link not available");
    return data.signedUrl;
  },

  async deleteEmployeeDocument(id: string, storagePath: string): Promise<void> {
    const { error } = await supabase.from("employee_documents").delete().eq("id", id);
    if (error) throw new Error(error.message);
    await supabase.storage.from("employee-docs").remove([storagePath]);
  },
} satisfies Partial<CrmAdapter>;
