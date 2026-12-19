import { type DbClient } from "@/lib/db-client";
type Admin = DbClient;

export const PAYMENT_ACTION_LABEL: Record<string, string> = {
  request_raised: "Payment request raised",
  sent_to_finance: "Sent to finance head",
  link_emailed: "Payment link emailed to customer",
  link_resent: "Payment link sent again",
  link_opened: "Customer opened the payment link",
  proof_submitted: "Customer submitted payment proof",
  cash_declared: "Customer declared a cash payment",
  assigned: "Assigned inside the finance team",
  confirmed: "Payment confirmed by finance",
  rejected: "Payment proof rejected by finance",
};

export interface PaymentEventInput {
  paymentRequestId?: string | null;
  projectId?: string | null;
  quotationId?: string | null;
  action: keyof typeof PAYMENT_ACTION_LABEL  ;
  note?: string | null;
  amount?: number | null;
  actorId?: string | null;
  actorName?: string | null;
  actorEmail?: string | null;
  /** Who acted: our team, the customer, or the system itself. */
  actorSide?: "team" | "customer" | "finance" | "system";
}

/** Writes one line of the payment audit trail. Never throws into the flow. */
export async function logPaymentEvent(admin: Admin, input: PaymentEventInput) {
  try {
    await admin.from("payment_events").insert({
      payment_request_id: input.paymentRequestId ?? null,
      project_id: input.projectId ?? null,
      quotation_id: input.quotationId ?? null,
      action: input.action,
      note: input.note ?? null,
      amount: input.amount ?? null,
      actor_id: input.actorId ?? null,
      actor_name: input.actorName ?? null,
      actor_email: input.actorEmail ?? null,
      actor_side: input.actorSide ?? "system",
    });
  } catch {
    /* the audit trail must never break a payment */
  }
}

/** Name + email of one of our people, used to stamp the audit trail. */
export async function actorIdentity(admin: Admin, userId: string | null | undefined) {
  if (!userId) return { name: null as string | null, email: null as string | null };
  const { data } = await admin
    .from("profiles")
    .select("full_name, email")
    .eq("id", userId)
    .maybeSingle();
  return { name: data?.full_name ?? null, email: data?.email ?? null };
}

/** Every finance head (super admins are the fallback when there is none). */
export async function financeHeads(admin: Admin) {
  const { data: heads } = await admin
    .from("user_roles")
    .select("user_id")
    .eq("role", "finance_head");
  let ids = (heads ?? []).map((r: { user_id: string }) => r.user_id);
  if (!ids.length) {
    const { data: admins } = await admin
      .from("user_roles")
      .select("user_id")
      .eq("role", "super_admin");
    ids = (admins ?? []).map((r: { user_id: string }) => r.user_id);
  }
  if (!ids.length) return [];
  const { data: people } = await admin
    .from("profiles")
    .select("id, full_name, email")
    .in("id", ids);
  return (people ?? []) as { id: string; full_name: string | null; email: string | null }[];
}

/**
 * Every payment request lands on the finance head's desk: they get an in-app
 * notification and the audit trail records exactly who it went to.
 */
export async function routeToFinanceHead(
  admin: Admin,
  opts: {
    paymentRequestId: string;
    projectId?: string | null;
    quotationId?: string | null;
    amount: number;
    customerName: string | null;
    reason: string;
  },
) {
  const heads = await financeHeads(admin);
  if (heads.length) {
    const amountText = `₹${Math.round(opts.amount).toLocaleString("en-IN")}`;
    await admin.from("notifications").insert(
      heads.map((h) => ({
        user_id: h.id,
        is_read: false,
        title: `Payment to verify — ${amountText}`,
        body: `${opts.customerName ?? "A customer"}: ${opts.reason}`,
        link: "/payments",
      })),
    );
  }

  await logPaymentEvent(admin, {
    paymentRequestId: opts.paymentRequestId,
    projectId: opts.projectId ?? null,
    quotationId: opts.quotationId ?? null,
    action: "sent_to_finance",
    amount: opts.amount,
    note: heads.length
      ? `Waiting with the finance head: ${heads
          .map((h) => h.email ?? h.full_name ?? "finance head")
          .join(", ")}`
      : "No finance head is set up yet — any finance member can verify this.",
    actorSide: "system",
  });

  return heads;
}
