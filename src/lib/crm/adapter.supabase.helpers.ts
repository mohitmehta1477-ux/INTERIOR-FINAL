import { supabase } from "@/integrations/supabase/client";
import { notifyEvent } from "@/lib/notify.functions";

export const PROFILE_COLS =
  "id, full_name, email, company, employee_code, designation, designation_id, phone, department_id, manager_id, manager_locked, is_active, joined_on";

/** Reads the cached local session (no network round-trip) before falling back. */
export async function sessionUserId() {
  const { data } = await supabase.auth.getSession();
  if (data.session?.user?.id) return data.session.user.id;
  const { data: fresh } = await supabase.auth.getUser();
  return fresh.user?.id ?? null;
}

export async function requireUserId() {
  const id = await sessionUserId();
  if (!id) throw new Error("Not signed in");
  return id;
}


/** Fire-and-forget internal notification; never blocks or fails the action. */
export function notify(input: {
  title: string;
  lines: string[];
  userIds?: string[];
  emails?: string[];
  toSuperAdmins?: boolean;
}) {
  void notifyEvent({ data: input }).catch(() => undefined);
}

/** Friendly message when a lead's email/phone already exists. */
export function duplicateLeadMessage(message: string): string | null {
  if (!message.includes("leads_unique")) return null;
  if (message.includes("leads_unique_email_idx"))
    return "Duplicate lead: a lead already uses this email address.";
  if (message.includes("leads_unique_phone_idx"))
    return "Duplicate lead: a lead already uses this phone number.";
  return "Duplicate lead: these details already exist.";
}

/** Lovable Cloud (Postgres) implementation of the CRM data contract. */
