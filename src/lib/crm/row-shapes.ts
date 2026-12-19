/**
 * Turns database rows into the app's row types. Columns such as a status are plain text in
 * the database, so each value is checked against the options the app knows before the row
 * is treated as typed.
 */
import { isOneOf, oneOf, recordOf, textOr, textOrNull, toNumber } from "@/lib/checked";
import { quotationItemsOf } from "@/lib/json-shapes";

import {
  ATTENDANCE_STATUSES,
  LEAVE_TYPES,
  OFFER_STATUSES,
  SLIP_STATUSES,
  type LeaveStatus,
} from "./hrms";
import { REFUND_STATUSES } from "./extras";
import { PERM_ACTIONS, PERM_MODULES } from "./permissions";
import {
  ACTIVITY_TYPES,
  PROJECT_TYPES,
  type ActivityType,
  type LeadStatus,
  type ProjectRecord,
  type ProjectType,
  ROLES,
} from "./types";

const values = <T extends string>(options: readonly { value: T }[]): T[] =>
  options.map((option) => option.value);

/** Every lead status that can be stored, including the older ones kept for history. */
export const LEAD_STATUS_VALUES: readonly LeadStatus[] = [
  "follow_up",
  "interested",
  "qualified",
  "lost",
  "cancelled",
  "new",
  "contacted",
  "consultation_proposed",
  "site_visit_proposed",
  "quotation_sent",
  "payment_pending",
];
export const PROJECT_TYPE_VALUES = values(PROJECT_TYPES);
export const ACTIVITY_TYPE_VALUES = values(ACTIVITY_TYPES);
export const ATTENDANCE_STATUS_VALUES = values(ATTENDANCE_STATUSES);
export const LEAVE_TYPE_VALUES = values(LEAVE_TYPES);
export const LEAVE_STATUS_VALUES: readonly LeaveStatus[] = ["pending", "approved", "rejected"];
export const OFFER_STATUS_VALUES = values(OFFER_STATUSES);
export const SLIP_STATUS_VALUES = values(SLIP_STATUSES);
export const REFUND_STATUS_VALUES = values(REFUND_STATUSES);
export const PERM_MODULE_VALUES = values(PERM_MODULES);
export const PERM_ACTION_VALUES = values(PERM_ACTIONS);
export const ROLE_VALUES = values(ROLES);

/** A status outside the known list reads as an open follow-up, the first stage. */
export const leadStatusOf = (value: unknown): LeadStatus =>
  oneOf(LEAD_STATUS_VALUES, value, "follow_up");
export const projectTypeOf = (value: unknown): ProjectType =>
  oneOf(PROJECT_TYPE_VALUES, value, "other");
export const activityTypeOf = (value: unknown): ActivityType =>
  oneOf(ACTIVITY_TYPE_VALUES, value, "note");

/** A lead row with its status and project type checked. */
export function leadOf<R extends { status: string; project_type: string }>(row: R) {
  return {
    ...row,
    status: leadStatusOf(row.status),
    project_type: projectTypeOf(row.project_type),
  };
}

/** An activity row with its type checked. */
export function activityOf<R extends { activity_type: string }>(row: R) {
  return { ...row, activity_type: activityTypeOf(row.activity_type) };
}

/**
 * Keeps rows whose text column holds one of the allowed options, and types that column
 * accordingly. A row with a value the app does not know is left out rather than guessed.
 */
export function hasOption<K extends string, T extends string>(key: K, options: readonly T[]) {
  return <R extends Record<K, string>>(row: R): row is R & Record<K, T> =>
    isOneOf(options, row[key]);
}

/** A project as the database function for visible projects returns it. */
export function projectRecordOf(value: unknown): ProjectRecord {
  const row = recordOf(value);
  return {
    id: textOr(row["id"], ""),
    parent_project_id: textOrNull(row["parent_project_id"]),
    lead_id: textOr(row["lead_id"], ""),
    quotation_id: textOrNull(row["quotation_id"]),
    name: textOr(row["name"], ""),
    customer_name: textOrNull(row["customer_name"]),
    customer_email: textOrNull(row["customer_email"]),
    customer_user_id: textOrNull(row["customer_user_id"]),
    department_id: textOrNull(row["department_id"]),
    owner_id: textOrNull(row["owner_id"]),
    services: quotationItemsOf(row["services"]),
    total_amount: toNumber(row["total_amount"] ?? 0),
    advance_paid: toNumber(row["advance_paid"] ?? 0),
    status: textOr(row["status"], ""),
    start_date: textOrNull(row["start_date"]),
    end_date: textOrNull(row["end_date"]),
    notify_customer: row["notify_customer"] !== false,
    created_at: textOr(row["created_at"], ""),
  };
}
