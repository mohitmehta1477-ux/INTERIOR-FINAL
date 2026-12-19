import { computeReconciliation, type ReconRow, type ReconSummary } from "./crm/reconciliation-core";
import { type DbClient } from "@/lib/db-client";

type Admin = DbClient;
export type { ReconRow, ReconSummary };

/**
 * Cross-checks every project's books: what the project record says was
 * received, what the payment stages say, and what the audit trail confirmed —
 * then flags any gap, refund or reversal that the numbers cannot explain.
 */
export async function buildReconciliation(admin: Admin): Promise<{
  rows: ReconRow[];
  summary: ReconSummary;
}> {
  const [{ data: projects }, { data: stages }, { data: requests }, { data: events }] =
    await Promise.all([
      admin
        .from("projects")
        .select("id, name, customer_name, total_amount, advance_paid, created_at")
        .order("created_at", { ascending: false })
        .limit(500),
      admin.from("project_payments").select("project_id, amount, status"),
      admin.from("payment_requests").select("project_id, amount, status, purpose"),
      admin.from("payment_events").select("project_id, action, amount"),
    ]);
  return computeReconciliation(projects ?? [], stages ?? [], requests ?? [], events ?? []);
}
