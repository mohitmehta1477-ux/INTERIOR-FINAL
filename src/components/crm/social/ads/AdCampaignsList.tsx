import {OutsideAction} from "../Growth";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { SocialBoard, SocialTask } from "@/lib/crm/social";
import { adsApi, type AdRefresh } from "@/lib/crm/social-ads";
import { label, onError, when } from "../shared";
import { adProviderName, adStatus, costPerLead, figure, money } from "./ads-text";

export function adsRefreshMessage(result: AdRefresh): string {
  const accounts = result.accounts ?? [];
  if (!result.campaigns.length && !accounts.length) return "No campaign is running or paused yet.";
  const ok = result.campaigns.filter((c) => c.ok), read = accounts.filter((a) => a.ok);
  const leads = [...ok, ...read].reduce((sum, c) => sum + (c.leads ?? 0), 0), failed = result.campaigns.length - ok.length + accounts.length - read.length;
  const outside = read.reduce((sum, a) => sum + (a.campaigns ?? 0), 0);
  return `${ok.length} campaign${ok.length === 1 ? "" : "s"} updated${outside ? `, ${outside} made outside the CRM read` : ""}${leads ? `, ${leads} new lead${leads === 1 ? "" : "s"} added to Lead Desk` : ""}${failed ? `; ${failed} could not be read` : ""}.`;
}

/** Ad campaigns, apart from organic posts: every ad task the person may open, with its campaign's stage and figures. */
export function AdCampaignsList({ board, onOpen, onAssign }: { board: SocialBoard; onOpen: (task: SocialTask) => void; onAssign: () => void }) {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["ads-campaigns"], queryFn: adsApi.list, refetchInterval: 60000 });
  const refresh = useMutation({
    mutationFn: adsApi.refresh,
    onSuccess: async (result) => { await qc.invalidateQueries({ queryKey: ["ads-campaigns"] }); await qc.invalidateQueries({ queryKey: ["ads-report"] }); toast.success(adsRefreshMessage(result)); },
    onError,
  });
  if (list.isPending) return <p className="text-sm text-muted-foreground">Loading ad campaigns…</p>;
  if (list.isError) return <p role="alert" className="text-sm text-destructive">{list.error.message}</p>;
  const data = list.data;
  if (!data.ready) return <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">Ad campaigns are not set up on the server yet. The Super Admin imports the latest database file (all-additive-tables.sql) on Hostinger first.</p>;
  const connected = (provider: string) => data.accounts.filter((a) => a.provider === provider);
  const outside = data.external ?? [];
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <p className="text-sm text-muted-foreground">
          {(["meta", "google"] as const).map((provider) => { const list = connected(provider); return `${adProviderName(provider)}: ${list.length ? list.map((account) => (account.needsReconnect ? `${account.accountName} needs Reconnect` : account.accountName)).join(", ") : "not connected"}`; }).join(" · ")}
        </p>
        {data.canManage && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={refresh.isPending} onClick={() => refresh.mutate()}>{refresh.isPending ? "Reading…" : "Refresh figures"}</Button>
            <Button type="button" onClick={onAssign}><Plus className="size-4" />Assign ad task</Button>
          </div>
        )}
      </div>
      {data.campaigns.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">{data.canManage ? "No ad task yet. Press Assign ad task and choose the work type “Ad Campaign”." : "No ad task has been assigned to you yet."}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[56rem] text-sm">
            <thead className="bg-muted text-left text-xs text-muted-foreground"><tr>{["Campaign", "Platform", "Assigned to", "Task stage", "Campaign", "Daily budget", "Spent", "Clicks", "Leads", "Cost per lead"].map((title, index) => <th key={`${title}-${index}`} className="p-3 font-medium whitespace-nowrap">{title}</th>)}</tr></thead>
            <tbody>
              {data.campaigns.map((c) => {
                const task = board.tasks.find((t) => t.id === c.taskId);
                const status = adStatus(c.status);
                return (
                  <tr key={c.taskId} className="border-t align-top">
                    <td className="p-3"><button type="button" className="text-left font-medium underline-offset-2 hover:underline disabled:no-underline" disabled={!task} onClick={() => { if (task) onOpen(task); }}>{c.name || c.taskTitle}</button>{c.name && c.name !== c.taskTitle ? <p className="text-xs text-muted-foreground">{c.taskTitle}</p> : null}<p className="text-xs text-muted-foreground">Due {when(c.deadline)}</p></td>
                    <td className="p-3 whitespace-nowrap">{adProviderName(c.provider)}</td>
                    <td className="p-3 whitespace-nowrap">{c.assignee ?? "—"}</td>
                    <td className="p-3 whitespace-nowrap">{label(c.taskStatus)}</td>
                    <td className="p-3 whitespace-nowrap"><Badge variant={status.variant}>{status.label}</Badge></td>
                    <td className="p-3 whitespace-nowrap">{c.dailyBudget ? money(c.dailyBudget, c.currency) : "—"}</td>
                    <td className="p-3 whitespace-nowrap">{c.launchedAt ? money(c.spend, c.currency) : "—"}</td>
                    <td className="p-3 whitespace-nowrap">{c.launchedAt ? figure(c.clicks) : "—"}</td>
                    <td className="p-3 whitespace-nowrap">{figure(c.leads)}</td>
                    <td className="p-3 whitespace-nowrap">{costPerLead(c.spend, c.leads, c.currency)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {outside.length > 0 && (
        <section className="grid gap-2" aria-label="Campaigns created outside the CRM">
          <div><h3 className="font-semibold">Created outside the CRM</h3><p className="text-sm text-muted-foreground">Campaigns made directly at Meta or Google in a connected account. They are read in with their figures and leads about every half hour and can be paused or resumed here by the Head or Super Admin on supported campaigns.</p></div>
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[56rem] text-sm">
              <thead className="bg-muted text-left text-xs text-muted-foreground"><tr>{["Campaign", "Platform", "Ad account", "Now", "Daily budget", "Spent", "Clicks", "Leads", "Cost per lead", "Last read"].map((title) => <th key={title} className="p-3 font-medium whitespace-nowrap">{title}</th>)}</tr></thead>
              <tbody>
                {outside.map((c) => (
                  <tr key={c.id} className="border-t">
                    <td className="p-3 font-medium">{c.name} {c.kind!=="VIDEO"&&["active","paused"].includes(c.status)&&<OutsideAction id={c.id} name={c.name} status={c.status}/>}</td>
                    <td className="p-3 whitespace-nowrap">{adProviderName(c.provider)}</td>
                    <td className="p-3 whitespace-nowrap">{c.accountName ?? `ID ${c.accountId} (disconnected)`}</td>
                    <td className="p-3 whitespace-nowrap"><Badge variant={c.status === "active" ? "default" : "outline"}>{label(c.status)}</Badge></td>
                    <td className="p-3 whitespace-nowrap">{c.dailyBudget ? money(c.dailyBudget, c.currency) : "—"}</td>
                    <td className="p-3 whitespace-nowrap">{money(c.spend, c.currency)}</td>
                    <td className="p-3 whitespace-nowrap">{figure(c.clicks)}</td>
                    <td className="p-3 whitespace-nowrap">{figure(c.leads)}</td>
                    <td className="p-3 whitespace-nowrap">{costPerLead(c.spend, c.leads, c.currency)}</td>
                    <td className="p-3 whitespace-nowrap">{when(c.syncedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <p className="text-xs text-muted-foreground">Open a campaign to prepare it, review it or, after approval, launch, pause or resume it. Leads counts the enquiries that reached Lead Desk marked with the campaign.</p>
    </div>
  );
}
