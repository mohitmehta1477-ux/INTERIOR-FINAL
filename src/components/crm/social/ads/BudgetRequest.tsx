import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { adsApi, type AdBudgetRequest } from "@/lib/crm/social-ads";
import { field, onError } from "../shared";
import { adFailureText, money } from "./ads-text";

/** Raising the daily budget of a launched campaign: one person asks, a reviewer who did not ask approves, and only then
 * is the new budget sent to the platform. The server decides who may do which. */
export function BudgetRequest({ taskId, current, currency, request, canRequest, canDecide }: { taskId: string; current: number; currency: string; request: AdBudgetRequest | null; canRequest: boolean; canDecide: boolean }) {
  const qc = useQueryClient();
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const refresh = async () => { await qc.invalidateQueries({ queryKey: ["ads-campaign", taskId] }); await qc.invalidateQueries({ queryKey: ["ads-campaigns"] }); await qc.invalidateQueries({ queryKey: ["social-detail", taskId] }); };
  const ask = useMutation({ mutationFn: () => adsApi.requestBudget({ taskId, dailyBudget: Number(amount), reason }), onSuccess: async () => { setAmount(""); setReason(""); await refresh(); toast.success("Budget increase sent for approval"); }, onError });
  const decide = useMutation({
    mutationFn: (approve: boolean) => adsApi.decideBudget({ id: request?.id ?? "", approve }),
    onSuccess: async (result, approve) => { await refresh(); if (result.ok) toast.success(approve ? "Budget raised at the platform" : "Budget increase rejected"); else toast.error(adFailureText(result.reason, result.detail)); },
    onError,
  });
  if (!request && !canRequest) return null;
  const higher = Number(amount) > current;
  return (
    <section className="grid gap-3 rounded-lg border p-3" aria-label="Daily budget increase">
      <h4 className="text-sm font-semibold">Daily budget increase</h4>
      {request ? (
        <>
          <p className="text-sm">{request.requester ?? "Someone"} asked to raise the daily budget from <span className="font-semibold">{money(request.from, currency)}</span> to <span className="font-semibold">{money(request.to, currency)}</span>.{request.reason ? ` Reason: ${request.reason}` : ""}</p>
          {request.failure && <p role="alert" className="text-sm text-destructive">The platform refused the last attempt: “{request.failure}”. The budget is unchanged.</p>}
          {canDecide ? (
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" disabled={decide.isPending} onClick={() => decide.mutate(true)}>Approve and raise budget</Button>
              <Button type="button" size="sm" variant="outline" disabled={decide.isPending} onClick={() => decide.mutate(false)}>Reject</Button>
            </div>
          ) : <p className="text-xs text-muted-foreground">Waiting for approval by a reviewer who did not ask for it. Nothing changes at the platform until then.</p>}
        </>
      ) : (
        <form className="grid gap-3 sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); if (higher) ask.mutate(); }}>
          <label className={field}>New daily budget<Input type="number" min={0} step="0.01" value={amount} placeholder={String(current)} onChange={(e) => setAmount(e.target.value)} /></label>
          <label className={field}>Reason<Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></label>
          <Button type="submit" variant="outline" disabled={!higher || ask.isPending}>Ask for approval</Button>
          <p className="text-xs text-muted-foreground sm:col-span-3">Now {money(current, currency)} a day. A higher budget takes effect only after approval.</p>
        </form>
      )}
    </section>
  );
}
