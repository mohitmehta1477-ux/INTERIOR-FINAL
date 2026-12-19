// Pure reconciliation rules shared by the Cloud server and the Hostinger MySQL server.
export interface ReconRow {
  projectId: string;
  projectName: string;
  customerName: string | null;
  totalAmount: number;
  advancePaid: number;
  stagesPaid: number;
  /** Money confirmed in the audit trail (plus) minus refunds / reversals. */
  ledgerReceived: number;
  refunded: number;
  reversals: number;
  underVerification: number;
  received: number;
  outstanding: number;
  /** Anything the books cannot explain by themselves. */
  flags: { code: string; label: string; detail: string }[];
}

export interface ReconSummary {
  projects: number;
  totalAmount: number;
  received: number;
  outstanding: number;
  underVerification: number;
  refunded: number;
  reversals: number;
  flagged: number;
}

const num = (v: unknown) => Number(v ?? 0) || 0;
const inr = (n: number) => "₹" + Math.round(n).toLocaleString("en-IN");
/** Rounding noise in a rupee ledger should not be called an inconsistency. */
const TOLERANCE = 1;

/**
 * Cross-checks every project's books: what the project record says was
 * received, what the payment stages say, and what the audit trail confirmed —
 * then flags any gap, refund or reversal that the numbers cannot explain.
 */

type ProjectIn = { id: string; name: string | null; customer_name: string | null; total_amount: unknown; advance_paid: unknown };
type StageIn = { project_id: string | null; amount: unknown; status: string };
type RequestIn = { project_id: string | null; amount: unknown; status: string; purpose?: string | null };
type EventIn = { project_id: string | null; action: string; amount: unknown };

const group = <T,>(rows: T[] | null, key: (row: T) => string | null) => {
  const map = new Map<string, T[]>();
  for (const row of rows ?? []) {
    const id = key(row);
    if (!id) continue;
    const list = map.get(id);
    if (list) list.push(row);
    else map.set(id, [row]);
  }
  return map;
};

export function computeReconciliation(projects: ProjectIn[], stages: StageIn[], requests: RequestIn[], events: EventIn[]): {
  rows: ReconRow[];
  summary: ReconSummary;
} {

  const stagesBy = group(stages, (r) => r.project_id);
  const requestsBy = group(requests, (r) => r.project_id);
  const eventsBy = group(events, (r) => r.project_id);

  const rows: ReconRow[] = (projects ?? []).map((p) => {
    const projectStages = stagesBy.get(p.id) ?? [];
    const projectRequests = requestsBy.get(p.id) ?? [];
    const projectEvents = eventsBy.get(p.id) ?? [];

    const totalAmount = num(p.total_amount);
    const advancePaid = num(p.advance_paid);
    const stagesPaid = projectStages
      .filter((s) => s.status === "paid")
      .reduce((sum: number, s) => sum + num(s.amount), 0);
    const stagesPlanned = projectStages.reduce(
      (sum: number, s) => sum + num(s.amount),
      0,
    );
    const underVerification = projectRequests
      .filter((r) => ["pending", "assigned"].includes(r.status))
      .reduce((sum: number, r) => sum + num(r.amount), 0);

    const confirmed = projectEvents
      .filter((e) => e.action === "confirmed")
      .reduce((sum: number, e) => sum + num(e.amount), 0);
    const refunded = projectEvents
      .filter((e) => e.action === "refunded" || e.action === "refund")
      .reduce((sum: number, e) => sum + num(e.amount), 0);
    const reversals = projectEvents
      .filter((e) => e.action === "reverted" || e.action === "payment_reverted")
      .reduce((sum: number, e) => sum + num(e.amount), 0);
    const ledgerReceived = confirmed - refunded - reversals;

    const received = advancePaid + stagesPaid;
    const outstanding = totalAmount - received - underVerification;

    const flags: ReconRow["flags"] = [];

    const ledgerGap = ledgerReceived - received;
    if (Math.abs(ledgerGap) > TOLERANCE && projectEvents.length > 0) {
      flags.push({
        code: "ledger_mismatch",
        label: ledgerGap > 0 ? "Trail ahead of books" : "Books ahead of trail",
        detail: `Audit trail nets ${inr(ledgerReceived)} but the project shows ${inr(
          received,
        )} received (gap ${inr(Math.abs(ledgerGap))}).`,
      });
    }

    if (refunded + reversals > TOLERANCE) {
      flags.push({
        code: "refund_activity",
        label: "Refund / reversal on record",
        detail: `${inr(refunded)} refunded and ${inr(
          reversals,
        )} reversed — confirm the project total and stages were adjusted.`,
      });
    }

    if (received - totalAmount > TOLERANCE) {
      flags.push({
        code: "overcollected",
        label: "Collected more than the total",
        detail: `${inr(received)} received against a ${inr(
          totalAmount,
        )} project — a refund may be due.`,
      });
    }

    if (outstanding < -TOLERANCE) {
      flags.push({
        code: "negative_outstanding",
        label: "Negative outstanding",
        detail: `Received plus amounts under verification exceed the project value by ${inr(
          Math.abs(outstanding),
        )}.`,
      });
    }

    if (totalAmount > TOLERANCE && stagesPlanned - totalAmount > TOLERANCE) {
      flags.push({
        code: "stages_over_total",
        label: "Stages exceed project value",
        detail: `Payment stages add up to ${inr(stagesPlanned)} against a ${inr(
          totalAmount,
        )} project.`,
      });
    }

    if (totalAmount <= TOLERANCE && received > TOLERANCE) {
      flags.push({
        code: "missing_total",
        label: "No project value set",
        detail: `${inr(received)} received but the project has no total amount.`,
      });
    }

    return {
      projectId: p.id,
      projectName: p.name ?? "Untitled project",
      customerName: p.customer_name ?? null,
      totalAmount,
      advancePaid,
      stagesPaid,
      ledgerReceived,
      refunded,
      reversals,
      underVerification,
      received,
      outstanding,
      flags,
    };
  });

  const sum = (pick: (row: ReconRow) => number) =>
    rows.reduce((total, row) => total + pick(row), 0);

  return {
    rows,
    summary: {
      projects: rows.length,
      totalAmount: sum((r) => r.totalAmount),
      received: sum((r) => r.received),
      outstanding: sum((r) => r.outstanding),
      underVerification: sum((r) => r.underVerification),
      refunded: sum((r) => r.refunded),
      reversals: sum((r) => r.reversals),
      flagged: rows.filter((r) => r.flags.length > 0).length,
    },
  };
}
