import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";

import { ActiveStageBanner } from "@/components/crm/ActiveStageBanner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  getProjectCollection,
  raiseCollectionRequest,
} from "@/lib/finance-collection.functions";
import { resendPaymentLink } from "@/lib/payment-links.functions";
import {
  addProjectPayment,
  deleteProjectPayment,
  listProjectPayments,
  setProjectPaymentStatus,
} from "@/lib/payments.functions";

import { getPaymentStatus } from "@/lib/execution.functions";
import { toNumber } from "@/lib/checked";

const inr = (n: number) =>
  "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n || 0);

interface PaymentRow {
  id: string;
  stage: string | null;
  amount: number | null;
  due_date: string | null;
  paid_at: string | null;
  status: string | null;
}

interface Props {
  projectId: string;
  totalAmount: number;
  advancePaid: number;
  /** Delivery team / admins can add stages and mark them received. */
  canManage: boolean;
  /** Delivery teams: show stage names only, no money, and a request button. */
  hideAmounts?: boolean;
}

/**
 * Balance payments after the advance: the remaining amount is split into
 * stages that are collected as the work progresses.
 */
export function PaymentSchedule({
  projectId,
  totalAmount,
  advancePaid,
  canManage,
  hideAmounts = false,
}: Props) {
  const qc = useQueryClient();
  const list = useServerFn(listProjectPayments);
  const statusFn = useServerFn(getPaymentStatus);
  const add = useServerFn(addProjectPayment);
  const mark = useServerFn(setProjectPaymentStatus);
  const remove = useServerFn(deleteProjectPayment);

  const collectionFn = useServerFn(getProjectCollection);
  const raiseFn = useServerFn(raiseCollectionRequest);
  const resendFn = useServerFn(resendPaymentLink);
  const origin = typeof window === "undefined" ? "" : window.location.origin;


  const [reqAmount, setReqAmount] = useState("");
  const [reqMethod, setReqMethod] = useState<"online" | "cash">("online");
  const [reqNote, setReqNote] = useState("");
  const [reqStageId, setReqStageId] = useState("");

  const [stage, setStage] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("");

  const paymentsQuery = useQuery({
    queryKey: ["project-payments", projectId],
    queryFn: () => list({ data: { projectId } }),
    enabled: !hideAmounts,
  });
  const statusQuery = useQuery({ queryKey: ["project-payment-status", projectId], queryFn: () => statusFn({ data: { projectId } }), enabled: hideAmounts });

  const rows: PaymentRow[] = hideAmounts ? (statusQuery.data?.stages ?? []).map((r) => ({ ...r, amount: null })) : (paymentsQuery.data ?? []);
  const scheduled = rows.reduce((s, r) => s + toNumber(r.amount ?? 0), 0);
  const received = rows
    .filter((r) => r.status === "paid")
    .reduce((s, r) => s + toNumber(r.amount ?? 0), 0);
  const balance = toNumber(totalAmount) - toNumber(advancePaid) - received;
  const unscheduled = toNumber(totalAmount) - toNumber(advancePaid) - scheduled;

  const collection = useQuery({
    queryKey: ["project-collection", projectId],
    queryFn: () => collectionFn({ data: { projectId } }),
    enabled: !hideAmounts,
  });

  const pendingToCollect = Math.max(0, toNumber(collection.data?.pending ?? 0));

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["project-payments", projectId] });
    void qc.invalidateQueries({ queryKey: ["project-payment-status", projectId] });
    void qc.invalidateQueries({ queryKey: ["closure-checks", projectId] });
    void qc.invalidateQueries({ queryKey: ["project-collection", projectId] });
    void qc.invalidateQueries({ queryKey: ["active-payment-stage", projectId] });
  };

  const raiseMutation = useMutation({
    mutationFn: () =>
      raiseFn({
        data: {
          projectId,
          amount: Number(reqAmount),
          method: reqMethod,
          projectPaymentId: reqStageId || null,
          note: reqNote.trim() || null,
        },
      }),
    onSuccess: (res) => {
      setReqAmount("");
      setReqNote("");
      setReqStageId("");
      invalidate();
      if (res?.link) void navigator.clipboard.writeText(res.link).catch(() => {});
      toast.success(
        res?.emailed
          ? "Payment link emailed to the customer (link copied too)."
          : "Request raised — payment link copied, email could not be sent.",
      );
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const raiseMutationTeam = useMutation({
    mutationFn: (r: PaymentRow) =>
      raiseFn({
        data: {
          projectId,
          amount: toNumber(r.amount ?? 0),
          method: "online",
          projectPaymentId: r.id,
          note: "Raised by delivery team",
        },
      }),
    onSuccess: () => {
      invalidate();
      toast.success("Payment request sent to Finance.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const resendMutation = useMutation({
    mutationFn: (requestId: string) => resendFn({ data: { requestId } }),
    onSuccess: (res) => {
      invalidate();
      if (res?.link) void navigator.clipboard.writeText(res.link).catch(() => {});
      toast.success(
        res?.emailed ? "Payment link sent again." : "Link copied — email is not configured.",
      );
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const addMutation = useMutation({
    mutationFn: () =>
      add({
        data: {
          projectId,
          stage: stage.trim(),
          amount: Number(amount),
          dueDate: dueDate || null,
        },
      }),
    onSuccess: () => {
      setStage("");
      setAmount("");
      setDueDate("");
      invalidate();
      toast.success("Payment stage added.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const markMutation = useMutation({
    mutationFn: (v: { paymentId: string; paid: boolean }) => mark({ data: v }),
    onSuccess: (_d, v) => {
      invalidate();
      toast.success(v.paid ? "Payment recorded." : "Marked as pending again.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeMutation = useMutation({
    mutationFn: (paymentId: string) => remove({ data: { paymentId } }),
    onSuccess: () => {
      invalidate();
      toast.success("Stage removed.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (hideAmounts) {
    const requested = new Set(
      (statusQuery.data?.stages ?? [])
        .filter((r) => r.request_status === "pending" || r.request_status === "assigned")
        .map((r) => r.id),
    );
    return (
      <section className="border-border mt-5 border-t pt-4">
        <p className="eyebrow">Payment stages</p>
        {statusQuery.isLoading && <p className="loading-state text-muted-foreground mt-3 text-sm">Loading payment status…</p>}
        {statusQuery.isError && <p className="text-destructive mt-3 text-sm">Payment status could not be loaded.</p>}
        {!statusQuery.isLoading && !statusQuery.isError && rows.length === 0 && (
          <div className="border-border mt-3 flex items-center justify-between rounded-md border px-3 py-2 text-sm">
            <span>Payment status</span>
            {statusQuery.data?.fullyPaid ? (
              <span className="rounded bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                Paid
              </span>
            ) : (
              <span className="text-muted-foreground text-xs">Advance paid</span>
            )}
          </div>
        )}
        <ul className="mt-3 space-y-2">
          {rows.map((r) => (
            <li
              key={r.id}
              className="border-border flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2.5 text-sm"
            >
              <p className="font-medium">{r.stage}</p>
              {r.status === "paid" ? (
                <span className="bg-primary text-primary-foreground rounded-full px-2.5 py-0.5 text-xs">
                  Received
                </span>
              ) : requested.has(r.id) ? (
                <span className="bg-secondary text-secondary-foreground rounded-full px-2.5 py-0.5 text-xs">
                  Request raised
                </span>
              ) : (
                <Button
                  size="sm"
                  disabled={raiseMutationTeam.isPending}
                  onClick={() => raiseMutationTeam.mutate(r)}
                >
                  Raise payment request
                </Button>
              )}
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <section className="border-border mt-5 border-t pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="eyebrow">Balance payments</p>
        <p className="text-muted-foreground text-xs">
          Advance {inr(toNumber(advancePaid))} · received after advance {inr(received)} ·{" "}
          <span className="text-foreground font-medium">balance {inr(balance)}</span>
        </p>
      </div>

      <ActiveStageBanner projectId={projectId} />

      {paymentsQuery.isLoading && (
        <p className="loading-state text-muted-foreground mt-3 text-sm">Loading…</p>
      )}

      {!paymentsQuery.isLoading && rows.length === 0 && (
        <p className="text-muted-foreground mt-3 text-sm">
          No stages yet. The balance of {inr(unscheduled)} is collected as the work
          progresses.
        </p>
      )}

      {rows.length > 0 && (
        <ul className="mt-3 space-y-2">
          {rows.map((r) => (
            <li
              key={r.id}
              className="border-border flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2.5 text-sm"
            >
              <div className="min-w-0">
                <p className="font-medium">{r.stage}</p>
                <p className="text-muted-foreground text-xs">
                  {r.due_date
                    ? `Due ${new Date(r.due_date).toLocaleDateString("en-IN")}`
                    : "No due date"}
                  {r.status === "paid" && r.paid_at
                    ? ` · received ${new Date(r.paid_at).toLocaleDateString("en-IN")}`
                    : ""}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="numeral">{inr(Number(r.amount))}</span>
                <span
                  className={
                    r.status === "paid"
                      ? "bg-primary text-primary-foreground rounded-full px-2.5 py-0.5 text-xs"
                      : "bg-secondary text-secondary-foreground rounded-full px-2.5 py-0.5 text-xs"
                  }
                >
                  {r.status === "paid" ? "Received" : "Pending"}
                </span>
                {canManage && (
                  <>
                    <Button
                      size="sm"
                      variant={r.status === "paid" ? "ghost" : "default"}
                      disabled={markMutation.isPending}
                      onClick={() =>
                        markMutation.mutate({
                          paymentId: r.id,
                          paid: r.status !== "paid",
                        })
                      }
                    >
                      {r.status === "paid" ? "Undo" : "Mark received"}
                    </Button>
                    {r.status !== "paid" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={removeMutation.isPending}
                        onClick={() => removeMutation.mutate(r.id)}
                      >
                        Remove
                      </Button>
                    )}
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="border-border mt-5 border-t pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="eyebrow">Raise a collection request</p>
          <p className="text-muted-foreground text-xs">
            Pending to collect{" "}
            <span className="text-foreground font-medium">{inr(pendingToCollect)}</span>
            {toNumber(collection.data?.underVerification ?? 0) > 0
              ? ` · ${inr(Number(collection.data?.underVerification))} under verification`
              : ""}
          </p>
        </div>

        {pendingToCollect <= 0 ? (
          <p className="text-muted-foreground mt-3 text-sm">
            Nothing pending to collect on this project right now.
          </p>
        ) : (
          <form
            className="mt-3 grid gap-3 sm:grid-cols-[9rem_9rem_1fr_auto] sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              const value = Number(reqAmount);
              if (!value || value <= 0) {
                toast.error("Enter the amount you need to collect.");
                return;
              }
              if (value > pendingToCollect + 0.5) {
                toast.error(`You can request at most ${inr(pendingToCollect)}.`);
                return;
              }
              raiseMutation.mutate();
            }}
          >
            <div>
              <Label htmlFor={`req-amt-${projectId}`} className="text-xs">
                Amount to collect
              </Label>
              <Input
                id={`req-amt-${projectId}`}
                type="number"
                min={1}
                max={pendingToCollect}
                value={reqAmount}
                onChange={(e) => setReqAmount(e.target.value)}
                placeholder={String(Math.round(pendingToCollect))}
              />
            </div>
            <div>
              <Label htmlFor={`req-method-${projectId}`} className="text-xs">
                Mode
              </Label>
              <select
                id={`req-method-${projectId}`}
                className="hairline bg-card h-10 w-full rounded-lg border px-3 text-sm"
                value={reqMethod}
                onChange={(e) => setReqMethod(e.target.value === "cash" ? "cash" : "online")}
              >
                <option value="online">Online</option>
                <option value="cash">Cash</option>
              </select>
            </div>
            <div>
              <Label htmlFor={`req-stage-${projectId}`} className="text-xs">
                Against stage (optional)
              </Label>
              <select
                id={`req-stage-${projectId}`}
                className="hairline bg-card h-10 w-full rounded-lg border px-3 text-sm"
                value={reqStageId}
                onChange={(e) => {
                  setReqStageId(e.target.value);
                  const picked = rows.find((r) => r.id === e.target.value);
                  if (picked) setReqAmount(String(toNumber(picked.amount ?? 0)));
                }}
              >
                <option value="">Not linked to a stage</option>
                {rows
                  .filter((r) => r.status !== "paid")
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.stage} · {inr(Number(r.amount))}
                    </option>
                  ))}
              </select>
            </div>
            <Button type="submit" disabled={raiseMutation.isPending}>
              Raise request
            </Button>
            <div className="sm:col-span-4">
              <Input
                value={reqNote}
                onChange={(e) => setReqNote(e.target.value)}
                placeholder="Note for finance (reference, collection plan…)"
              />
            </div>
          </form>
        )}

        {(collection.data?.requests ?? []).length > 0 && (
          <ul className="mt-3 space-y-2 text-xs">
            {(collection.data?.requests ?? []).map((r) => {
              const link = r.public_token ? `${origin}/pay/${r.public_token}` : null;
              return (
                <li
                  key={r.id}
                  className="border-border flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2"
                >
                  <span className="text-muted-foreground">
                    {inr(toNumber(r.amount))} · {r.method} ·{" "}
                    {new Date(r.created_at).toLocaleDateString("en-IN")}
                    {r.link_sent_at
                      ? ` · link sent ${new Date(r.link_sent_at).toLocaleDateString("en-IN")}`
                      : " · link not sent"}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="text-foreground">{r.status}</span>
                    {link && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          void navigator.clipboard.writeText(link);
                          toast.success("Payment link copied.");
                        }}
                      >
                        Copy link
                      </Button>
                    )}
                    {r.status !== "confirmed" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={resendMutation.isPending}
                        onClick={() => resendMutation.mutate(r.id)}
                      >
                        {r.link_sent_at ? "Resend link" : "Send link"}
                      </Button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {canManage && (
        <form
          className="mt-4 grid gap-3 sm:grid-cols-[1fr_9rem_10rem_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            if (!stage.trim() || !Number(amount)) {
              toast.error("Add a stage name and an amount.");
              return;
            }
            addMutation.mutate();
          }}
        >
          <div>
            <Label htmlFor={`stage-${projectId}`} className="text-xs">
              Stage
            </Label>
            <Input
              id={`stage-${projectId}`}
              value={stage}
              onChange={(e) => setStage(e.target.value)}
              placeholder="On design sign-off"
            />
          </div>
          <div>
            <Label htmlFor={`amt-${projectId}`} className="text-xs">
              Amount
            </Label>
            <Input
              id={`amt-${projectId}`}
              type="number"
              min={0}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
            />
          </div>
          <div>
            <Label htmlFor={`due-${projectId}`} className="text-xs">
              Due date
            </Label>
            <Input
              id={`due-${projectId}`}
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={addMutation.isPending}>
            Add stage
          </Button>
        </form>
      )}
    </section>
  );
}
