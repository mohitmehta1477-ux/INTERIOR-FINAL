import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Download } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { listPaymentEvents, type PaymentEventRow } from "@/lib/payment-events.functions";
import { toNumber } from "@/lib/checked";


const inr = (n: number) =>
  "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n || 0);

/** Human labels, kept in the UI so the audit trail always reads plainly. */
const LABEL: Record<string, string> = {
  request_raised: "Payment request raised",
  sent_to_finance: "Sent to the finance head",
  link_emailed: "Payment link emailed to customer",
  link_resent: "Payment link sent again",
  link_opened: "Customer opened the payment link",
  proof_submitted: "Customer submitted payment proof",
  cash_declared: "Customer declared a cash payment",
  assigned: "Assigned inside the finance team",
  confirmed: "Payment confirmed by finance",
  rejected: "Payment proof rejected by finance",
};

/**
 * The hisaab: only money that finance confirmed counts as a plus, and a
 * reversal or refund counts as a minus. Everything else is a status step.
 */
function signOf(action: string): 1 | -1 | 0 {
  if (action === "confirmed") return 1;
  if (action === "refunded" || action === "reverted" || action === "payment_reverted")
    return -1;
  return 0;
}

/** Events a customer should never see (our internal desk movements). */
const INTERNAL_ACTIONS = new Set(["sent_to_finance", "assigned"]);

const when = (at: string) =>
  new Date(at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

function csvCell(value: string | number | null) {
  const text = value == null ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Detailed payment trail for one project: every step of every payment with a
 * running received / balance figure, plus a CSV download for accounts.
 */
export function PaymentActivityTimeline({
  projectId,
  customerView = false,
  totalAmount,
}: {
  projectId: string;
  customerView?: boolean;
  totalAmount?: number;
}) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const list = useServerFn(listPaymentEvents);
  const query = useQuery({
    queryKey: ["payment-events", projectId, customerView],
    queryFn: () => list({ data: { projectId } }),
  });


  const all = (query.data ?? []) as PaymentEventRow[];
  const visibleRows = customerView
    ? all.filter((r) => !INTERNAL_ACTIONS.has(r.action))
    : all;

  // The list arrives newest-first; the running balance is built oldest-first so
  // the hisaab stays correct even when the view is narrowed to a date range.
  const oldestFirst = [...visibleRows].toReversed();
  const fullLedger = oldestFirst.reduce<
    { row: PaymentEventRow; sign: number; delta: number; balance: number }[]
  >((ledgerSoFar, r) => {
    const sign = signOf(r.action);
    const delta = sign * toNumber(r.amount ?? 0);
    const balance = (ledgerSoFar.at(-1)?.balance ?? 0) + delta;
    return [...ledgerSoFar, { row: r, sign, delta, balance }];
  }, []);
  const running = fullLedger.at(-1)?.balance ?? 0;

  const fromTime = from ? new Date(`${from}T00:00:00`).getTime() : null;
  const toTime = to ? new Date(`${to}T23:59:59.999`).getTime() : null;
  const inRange = (at: string) => {
    const t = new Date(at).getTime();
    if (fromTime != null && t < fromTime) return false;
    if (toTime != null && t > toTime) return false;
    return true;
  };
  const ledger = fullLedger.filter((l) => inRange(l.row.created_at));
  const filtered = fromTime != null || toTime != null;

  // Money that came in / went out inside the selected range.
  const inRangeIn = ledger
    .filter((l) => l.sign > 0)
    .reduce((sum, l) => sum + l.delta, 0);
  const inRangeOut = ledger
    .filter((l) => l.sign < 0)
    .reduce((sum, l) => sum + -l.delta, 0);
  const openingBalance = ledger.length ? ledger[0]!.balance - ledger[0]!.delta : running;
  const closingBalance = ledger.length ? ledger[ledger.length - 1]!.balance : running;
  const received = filtered ? closingBalance : running;
  const outstanding =
    totalAmount != null ? Math.max(toNumber(totalAmount) - received, 0) : null;

  function setPreset(days: number | null) {
    if (days == null) {
      setFrom("");
      setTo("");
      return;
    }
    const end = new Date();
    const start = new Date(end.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
    setFrom(start.toISOString().slice(0, 10));
    setTo(end.toISOString().slice(0, 10));
  }

  function downloadCsv() {
    const header = [
      "Date",
      "Activity",
      "Amount In",
      "Amount Out",
      "Running Received",
      "By",
      "Side",
      "Note",
    ];
    const rangeNote = filtered
      ? [
          [
            `Range ${from || "start"} to ${to || "today"}`,
            "Opening received so far",
            "",
            "",
            Math.round(openingBalance),
            "",
            "",
            "",
          ]
            .map(csvCell)
            .join(","),
        ]
      : [];
    const lines = [...ledger].toReversed().map((l) =>
      [
        when(l.row.created_at),
        LABEL[l.row.action] ?? l.row.action,
        l.sign > 0 ? Math.round(l.delta) : "",
        l.sign < 0 ? Math.round(-l.delta) : "",
        Math.round(l.balance),
        l.row.actor_name ?? l.row.actor_email ?? "System",
        l.row.actor_side,
        l.row.note ?? "",
      ]
        .map(csvCell)
        .join(","),
    );
    const csv = [header.join(","), ...rangeNote, ...lines].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    const suffix = filtered ? `-${from || "start"}_${to || "today"}` : "";
    a.href = url;
    a.download = `payment-trail-${projectId.slice(0, 8)}${suffix}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }


  if (query.isLoading) {
    return <p className="loading-state text-muted-foreground mt-4 text-sm">Loading payment trail…</p>;
  }

  return (
    <div className="border-border mt-4 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="eyebrow">Payment trail</p>
        {ledger.length > 0 && (
          <Button variant="ghost" size="sm" onClick={downloadCsv}>
            <Download className="size-4" /> Download CSV
          </Button>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div className="grid gap-1">
          <Label htmlFor={`trail-from-${projectId}`} className="eyebrow">
            From
          </Label>
          <Input
            id={`trail-from-${projectId}`}
            type="date"
            value={from}
            max={to || undefined}
            onChange={(e) => setFrom(e.target.value)}
            className="w-[150px]"
          />
        </div>
        <div className="grid gap-1">
          <Label htmlFor={`trail-to-${projectId}`} className="eyebrow">
            To
          </Label>
          <Input
            id={`trail-to-${projectId}`}
            type="date"
            value={to}
            min={from || undefined}
            onChange={(e) => setTo(e.target.value)}
            className="w-[150px]"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setPreset(30)}>
            Last 30 days
          </Button>
          <Button variant="outline" size="sm" onClick={() => setPreset(90)}>
            Last 90 days
          </Button>
          {filtered && (
            <Button variant="ghost" size="sm" onClick={() => setPreset(null)}>
              Clear
            </Button>
          )}
        </div>
      </div>

      {ledger.length === 0 ? (
        <p className="text-muted-foreground mt-3 text-sm">
          {filtered
            ? "No payment activity in the selected dates. Widen the range to see more."
            : "No payment activity yet. Every request, reminder and confirmation appears here."}
        </p>
      ) : (
        <>
          <div className="bg-secondary/40 hairline mt-3 flex flex-wrap gap-x-8 gap-y-2 rounded-lg border p-4 text-sm">
            <div>
              <p className="eyebrow">Received {filtered ? "till range end" : ""}</p>
              <p className="numeral mt-1 text-base">{inr(received)}</p>
            </div>
            {outstanding != null && (
              <div>
                <p className="eyebrow">Still to collect</p>
                <p className="numeral mt-1 text-base">{inr(outstanding)}</p>
              </div>
            )}
            {filtered && (
              <>
                <div>
                  <p className="eyebrow">Opening</p>
                  <p className="numeral mt-1 text-base">{inr(openingBalance)}</p>
                </div>
                <div>
                  <p className="eyebrow">In this range</p>
                  <p className="numeral text-primary mt-1 text-base">+{inr(inRangeIn)}</p>
                </div>
                {inRangeOut > 0 && (
                  <div>
                    <p className="eyebrow">Out this range</p>
                    <p className="numeral text-destructive mt-1 text-base">
                      −{inr(inRangeOut)}
                    </p>
                  </div>
                )}
              </>
            )}
            <div>
              <p className="eyebrow">Entries</p>
              <p className="numeral mt-1 text-base">{ledger.length}</p>
            </div>
          </div>


          <ul className="mt-3 space-y-3">
            {[...ledger].toReversed().map((l) => (
              <li key={l.row.id} className="text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">
                    {LABEL[l.row.action] ?? l.row.action}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    {when(l.row.created_at)}
                    {!customerView
                      ? ` · ${l.row.actor_name ?? l.row.actor_email ?? "System"}`
                      : ""}
                  </span>
                </div>
                {l.row.note && (
                  <p className="text-muted-foreground mt-0.5">{l.row.note}</p>
                )}
                <div className="mt-0.5 flex flex-wrap items-baseline gap-3">
                  {l.sign !== 0 ? (
                    <span
                      className={`numeral text-sm font-semibold ${
                        l.sign > 0 ? "text-primary" : "text-destructive"
                      }`}
                    >
                      {l.sign > 0 ? "+" : "−"}
                      {inr(Math.abs(l.delta))}
                    </span>
                  ) : l.row.amount != null ? (
                    <span className="text-muted-foreground numeral text-sm">
                      {inr(toNumber(l.row.amount))}
                    </span>
                  ) : null}
                  {l.sign !== 0 && (
                    <span className="text-muted-foreground text-xs">
                      Received so far {inr(l.balance)}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
