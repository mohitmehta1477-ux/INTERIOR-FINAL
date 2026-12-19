// Cross-role extras: holidays, daily work logs, refunds, employee documents.

export interface Holiday {
  id: string;
  holiday_date: string;
  title: string;
  description: string | null;
}

export interface WorkLog {
  id: string;
  user_id: string;
  project_id: string | null;
  log_date: string;
  hours: number | null;
  summary: string;
  created_at: string;
}

export type RefundStatus = "pending" | "approved" | "rejected" | "processed";

export interface RefundRequest {
  id: string;
  project_id: string | null;
  payment_request_id: string | null;
  amount: number;
  reason: string | null;
  status: RefundStatus;
  requested_by: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  processed_at: string | null;
  reference: string | null;
  created_at: string;
}

export interface EmployeeDocument {
  id: string;
  user_id: string;
  title: string;
  doc_type: string;
  storage_path: string;
  file_name: string;
  size_bytes: number | null;
  created_at: string;
}

export const DOC_TYPES = [
  { value: "id_proof", label: "ID proof" },
  { value: "pan", label: "PAN" },
  { value: "aadhaar", label: "Aadhaar" },
  { value: "offer_letter", label: "Signed offer letter" },
  { value: "education", label: "Education" },
  { value: "other", label: "Other" },
] as const;

export function docTypeLabel(v: string): string {
  return DOC_TYPES.find((d) => d.value === v)?.label ?? v;
}

export const REFUND_STATUSES: { value: RefundStatus; label: string }[] = [
  { value: "pending", label: "Pending" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "processed", label: "Processed" },
];
