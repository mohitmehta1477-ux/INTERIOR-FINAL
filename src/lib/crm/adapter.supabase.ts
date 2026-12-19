import { supabase } from "@/integrations/supabase/client";
import { assignEmployeePosition, createEmployeeAccount, deleteEmployeeAccount, setEmployeePassword } from "@/lib/admin.functions";
import { statusLabel } from "./types";
import type { CrmAdapter } from "./adapter";
import type { UserPermission } from "./permissions";
import type { Activity, ActivityInput, AuditEntry, CurrentUser, Department, Employee, Lead, LeadInput, Profile, Role, Target } from "./types";
import { PERM_ACTION_VALUES, PERM_MODULE_VALUES, activityOf, hasOption, leadOf } from "./row-shapes";
import { PROFILE_COLS, sessionUserId, requireUserId, notify, duplicateLeadMessage } from "@/lib/crm/adapter.supabase.helpers";
import { supabaseHrAdapter } from "@/lib/crm/adapter.supabase.hr";
export const supabaseAdapter: CrmAdapter = {
  async signUp({ email, password, fullName, company }) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: window.location.origin,
        data: { full_name: fullName, company },
      },
    });
    if (error) throw new Error(error.message);
    return { needsEmailConfirmation: !data.session };
  },

  async signIn({ email, password }) {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
  },

  async signOut() {
    await supabase.auth.signOut();
  },

  async getCurrentUserId() {
    return sessionUserId();
  },

  async getCurrentUser(): Promise<CurrentUser | null> {
    const id = await sessionUserId();
    if (!id) return null;

    const [{ data: profile }, { data: roleRows }] = await Promise.all([
      supabase.from("profiles").select(PROFILE_COLS).eq("id", id).maybeSingle(),
      supabase.from("user_roles").select("role").eq("user_id", id),
    ]);

    const roles = (roleRows ?? []).map((r) => r.role);
    const isSuperAdmin = roles.includes("super_admin");
    const isSalesHead = roles.includes("sales_head") || roles.includes("team_head");
    const isHr =
      isSuperAdmin || roles.includes("hr_head") || roles.includes("hr_executive");
    return {
      id,
      profile: (profile) ?? null,
      roles,
      isSuperAdmin,
      isSalesHead,
      isHr,
      canManageTeam: isSuperAdmin || isSalesHead || isHr,
      socialMedia: false,
      socialManager: false,
      socialHead: false,
    };
  },

  async listMyPermissions(): Promise<UserPermission[]> {
    const id = await requireUserId();
    const { data, error } = await supabase
      .from("user_permissions")
      .select("id, user_id, module, action, granted_by, expires_at, note, created_at")
      .eq("user_id", id);
    if (error) throw new Error(error.message);
    return (data ?? []).filter(hasOption("module", PERM_MODULE_VALUES)).filter(hasOption("action", PERM_ACTION_VALUES));
  },

  async listPermissions(): Promise<UserPermission[]> {
    const { data, error } = await supabase
      .from("user_permissions")
      .select("id, user_id, module, action, granted_by, expires_at, note, created_at")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).filter(hasOption("module", PERM_MODULE_VALUES)).filter(hasOption("action", PERM_ACTION_VALUES));
  },

  async grantPermission(input): Promise<void> {
    const grantor = await requireUserId();
    const { error } = await supabase.from("user_permissions").upsert(
      {
        user_id: input.user_id,
        module: input.module,
        action: input.action,
        expires_at: input.expires_at,
        note: input.note,
        granted_by: grantor,
      },
      { onConflict: "user_id,module,action" },
    );
    if (error) throw new Error(error.message);
  },

  async revokePermission({ user_id, module, action }): Promise<void> {
    const { error } = await supabase
      .from("user_permissions")
      .delete()
      .eq("user_id", user_id)
      .eq("module", module)
      .eq("action", action);
    if (error) throw new Error(error.message);
  },

  async getProfile(): Promise<Profile | null> {

    const id = await requireUserId();
    const { data, error } = await supabase
      .from("profiles")
      .select(PROFILE_COLS)
      .eq("id", id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data) ?? null;
  },

  async superAdminExists(): Promise<boolean> {
    const { data, error } = await supabase.rpc("super_admin_exists");
    if (error) throw new Error(error.message);
    return data === true;
  },

  async createEmployee(input): Promise<void> {
    await createEmployeeAccount({ data: input });
  },

  async assignPosition(input): Promise<void> {
    await assignEmployeePosition({ data: input });
  },

  async deleteEmployee(userId: string): Promise<void> {
    await deleteEmployeeAccount({ data: { userId } });
  },

  async setEmployeePassword(userId: string, password: string): Promise<void> {
    await setEmployeePassword({ data: { userId, password } });
  },

  async createDepartment(input): Promise<void> {
    const { error } = await supabase.from("departments").insert(input);
    if (error) throw new Error(error.message);
  },

  async updateDepartment(id, input): Promise<void> {
    const { error } = await supabase.from("departments").update(input).eq("id", id);
    if (error) throw new Error(error.message);
  },

  async deleteDepartment(id: string): Promise<void> {
    const { error } = await supabase.from("departments").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },

  async listDepartments(): Promise<Department[]> {
    const { data, error } = await supabase
      .from("departments")
      .select("id, name, description, head_id")
      .order("name");
    if (error) throw new Error(error.message);
    return (data ?? []);
  },

  async listEmployees(): Promise<Employee[]> {
    const [{ data: profiles, error }, { data: roleRows }] = await Promise.all([
      supabase.from("profiles").select(PROFILE_COLS).order("full_name"),
      supabase.from("user_roles").select("user_id, role"),
    ]);
    if (error) throw new Error(error.message);

    const roleMap = new Map<string, Role[]>();
    for (const r of roleRows ?? []) {
      const list = roleMap.get(r.user_id) ?? [];
      list.push(r.role);
      roleMap.set(r.user_id, list);
    }
    return (profiles ?? []).map((p) => ({
      ...(p),
      roles: roleMap.get((p).id) ?? [],
    }));
  },

  async updateEmployee(id: string, input: Partial<Profile>): Promise<void> {
    const { error } = await supabase.from("profiles").update(input).eq("id", id);
    if (error) throw new Error(error.message);
  },

  async setRoles(userId: string, roles: Role[]): Promise<void> {
    const { error: delErr } = await supabase
      .from("user_roles")
      .delete()
      .eq("user_id", userId);
    if (delErr) throw new Error(delErr.message);
    if (roles.length === 0) return;
    const { error } = await supabase
      .from("user_roles")
      .insert(roles.map((role) => ({ user_id: userId, role })));
    if (error) throw new Error(error.message);
  },

  async listLeads(): Promise<Lead[]> {
    const { data, error } = await supabase
      .from("leads")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map(leadOf);
  },

  async createLead(input: LeadInput): Promise<Lead> {
    const userId = await requireUserId();
    const { assigned_to, ...rest } = input;
    const { data, error } = await supabase
      .from("leads")
      .insert({
        ...rest,
        user_id: userId,
        created_by: userId,
        assigned_to: assigned_to || userId,
      })
      .select("*")
      .single();
    if (error) throw new Error(duplicateLeadMessage(error.message) ?? error.message);

    const lead = leadOf(data);
    notify({
      title: `New lead: ${lead.name ?? "Untitled"}`,
      lines: [
        `A new lead was created${lead.phone ? ` (${lead.phone})` : ""}.`,
        `Status: ${lead.status ?? "new"}`,
      ],
      userIds: [assigned_to || userId],
      toSuperAdmins: true,
    });
    return lead;
  },

  async updateLead(id: string, input: Partial<LeadInput>): Promise<Lead> {
    const { data: before } = await supabase
      .from("leads")
      .select("status")
      .eq("id", id)
      .maybeSingle();

    const { data, error } = await supabase
      .from("leads")
      .update(input)
      .eq("id", id)
      .select("*")
      .single();
    if (error) throw new Error(duplicateLeadMessage(error.message) ?? error.message);

    const lead = leadOf(data);

    // Stage moved — keep the customer in the loop.
    if (input.status && before?.status && input.status !== before.status && lead.email) {
      notify({
        title: `Your project update — ${statusLabel(lead.status)}`,
        lines: [
          `Hello ${lead.name}, your enquiry has moved to "${statusLabel(lead.status)}".`,
          lead.next_follow_up
            ? `Our next follow-up with you is planned for ${lead.next_follow_up}.`
            : "Our team will be in touch with the next steps.",
          "Reply to this email if you have any questions.",
        ],
        emails: [lead.email],
      });
    }

    if (input.assigned_to) {
      notify({
        title: `Lead assigned: ${lead.name ?? "Untitled"}`,
        lines: ["A lead has been assigned to you in the CRM."],
        userIds: [input.assigned_to],
      });
    }
    return lead;
  },

  async deleteLead(id: string): Promise<void> {
    const { error } = await supabase.from("leads").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },

  async listActivities(leadId?: string): Promise<Activity[]> {
    let q = supabase
      .from("lead_activities")
      .select("*")
      .order("completed_at", { ascending: false })
      .limit(500);
    if (leadId) q = q.eq("lead_id", leadId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data ?? []).map(activityOf);
  },

  async logActivity(input: ActivityInput): Promise<Activity> {
    const userId = await requireUserId();
    const { data, error } = await supabase
      .from("lead_activities")
      .insert({ ...input, user_id: userId, completed_at: new Date().toISOString() })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return activityOf(data);
  },

  async listAudit(limit = 200, entityId?: string): Promise<AuditEntry[]> {
    let q = supabase
      .from("audit_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (entityId) q = q.eq("entity_id", entityId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data ?? []);
  },

  async listTargets(month: string): Promise<Target[]> {
    const { data, error } = await supabase
      .from("sales_targets")
      .select("id, user_id, period_month, revenue_target, lead_target")
      .eq("period_month", month);
    if (error) throw new Error(error.message);
    return (data ?? []);
  },

  async setTarget(input): Promise<void> {
    const userId = await requireUserId();
    const { error } = await supabase
      .from("sales_targets")
      .upsert({ ...input, created_by: userId }, { onConflict: "user_id,period_month" });
    if (error) throw new Error(error.message);
  },

  ...supabaseHrAdapter,
};
