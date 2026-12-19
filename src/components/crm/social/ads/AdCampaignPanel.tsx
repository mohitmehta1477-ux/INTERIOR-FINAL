import {Terms} from "../Growth";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { BudgetRequest } from "./BudgetRequest";
import { adsApi, type AdCampaignDetail, type AdDraft } from "@/lib/crm/social-ads";
import { onError, when } from "../shared";
import { CampaignEditor } from "./CampaignEditor";
import { MATCH_OPTIONS, META_CATEGORY_OPTIONS, META_CTA_OPTIONS, adFailureText, adProviderName, adStatus, costPerLead, figure, money } from "./ads-text";

const named = (options: readonly (readonly [string, string])[], value: string) => options.find(([key]) => key === value)?.[1] ?? "—";
const filled = (list: string[]) => list.map((line) => line.trim()).filter(Boolean);

/** The prepared campaign as the Manager reads it before approving. */
function rowsOf(draft: AdDraft, currency: string, link: string | null): [string, string][] {
  const rows: [string, string][] = [
    ["Platform", adProviderName(draft.provider)], ["Daily budget", draft.dailyBudget ? money(draft.dailyBudget, currency) : "—"],
    ["Runs", `${draft.startDate || "—"} to ${draft.endDate || "until paused"}`], ["Shown in", draft.locations.map((l) => l.name).join("; ") || "—"],
  ];
  if (draft.provider === "meta") {
    rows.push(["For", draft.objective === "leads" ? `Leads through the form “${draft.leadFormName || "—"}”` : "Visits to a web page"], ["Special ad category", named(META_CATEGORY_OPTIONS, draft.specialCategory)],
      ["Audience", `${draft.gender === "all" ? "Everyone" : draft.gender === "male" ? "Men" : "Women"}, ${draft.ageMin} to ${draft.ageMax}`], ["Ad text", draft.primaryText || "—"],
      ["Headline", [draft.headline, draft.description].filter(Boolean).join(" — ") || "—"], ["Button", named(META_CTA_OPTIONS, draft.cta)]);
  } else {
    rows.push(["Headlines", filled(draft.headlines).join(" | ") || "—"], ["Descriptions", filled(draft.descriptions).join(" | ") || "—"],
      ["Keywords", `${filled(draft.keywords).join(", ") || "—"} (${named(MATCH_OPTIONS, draft.keywordMatch).split(" (")[0]})`]);
  }
  if(draft.accountId) rows.push(["Billing account",draft.accountId]);
  for(const [key,value] of Object.entries(draft.advanced??{})) if(value&&String(value)) rows.push([key.replace(/([A-Z])/g," $1"),String(value)]);
  if (link) rows.push(["Opens", link]);
  return rows;
}

const CONFIRM = {
  launch: { title: "Launch this campaign?", action: "Launch campaign", done: "Campaign launched", body: (budget: string) => `The ad starts on its start date and spends up to ${budget} a day from the connected ad account until it ends or you pause it.` },
  pause: { title: "Pause this campaign?", action: "Pause campaign", done: "Campaign paused", body: () => "The ad stops showing and stops spending. You can resume it later." },
  resume: { title: "Resume this campaign?", action: "Resume campaign", done: "Campaign resumed", body: (budget: string) => `The ad shows again and spends up to ${budget} a day.` },
} as const;

/** Inside an ad task's window: the employee prepares the campaign, the reviewer reads it and, after approval, launches, pauses or resumes it. */
export function AdCampaignPanel({ taskId, detail }: { taskId: string; detail: AdCampaignDetail }) {
  const qc = useQueryClient();
  const campaign = detail.campaign ?? null;
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState<"launch" | "pause" | "resume" | null>(null);
  const run = useMutation({
    mutationFn: (op: "launch" | "pause" | "resume") => adsApi.run({ taskId, op }),
    onSuccess: async (result, op) => {
      setAsking(null);
      await qc.invalidateQueries({ queryKey: ["ads-campaign", taskId] });
      await qc.invalidateQueries({ queryKey: ["ads-campaigns"] });
      await qc.invalidateQueries({ queryKey: ["social-detail", taskId] });
      if (result.ok) toast.success(CONFIRM[op].done);
      else toast.error(adFailureText(result.reason, result.detail));
    },
    onError: (error) => { setAsking(null); onError(error); },
  });
  if (detail.ready === false) return <section className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground" aria-label="Ad campaign">Ad campaigns are not set up on the server yet. The Super Admin imports the latest database file first.</section>;
  const problems = detail.problems ?? [];
  const status = adStatus(campaign?.status ?? "not_prepared");
  const own = (detail.accounts ?? []).filter((a) => a.provider === campaign?.provider);
  const account = own.find((a) => a.accountId === campaign?.draft?.accountId) ?? own[0];
  const currency = campaign?.currency || account?.currency || "";
  const budget = campaign?.draft ? money(campaign.draft.dailyBudget, currency) : "";
  const showEditor = detail.canEdit === true && (editing || !campaign || problems.length > 0);
  const can = detail.can ?? { launch: false, pause: false, resume: false };
  const waiting = campaign?.status === "draft" && !can.launch && detail.canEdit !== true;
  return (
    <section className="grid gap-3 rounded-lg border p-4" aria-label="Ad campaign">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Ad campaign</h3>
        <Badge variant={status.variant}>{status.label}</Badge>
      </div>
      {showEditor ? <CampaignEditor taskId={taskId} detail={detail} onSaved={() => setEditing(false)} /> : null}
      {!showEditor && !campaign && <p className="text-sm text-muted-foreground">{detail.isAssignee ? "Press Start work, then prepare the campaign here." : "The assigned employee has not prepared the campaign yet."}</p>}
      {!showEditor && campaign?.draft && (
        <>
          <p className="font-medium">{campaign.name || "Untitled campaign"}</p>
          <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[10rem_minmax(0,1fr)]">
            {rowsOf(campaign.draft, currency, campaign.link).map(([title, value]) => <div key={title} className="contents"><dt className="text-muted-foreground">{title}</dt><dd className="min-w-0 break-words whitespace-pre-wrap">{value}</dd></div>)}
          </dl>
          {detail.canEdit === true && <div><Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}>Change campaign</Button></div>}
        </>
      )}
      {!showEditor && problems.length > 0 && campaign && <ul className="list-disc pl-5 text-sm text-destructive">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
      {campaign?.status === "failed" && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">The launch did not go through. {adFailureText(campaign.lastError, campaign.lastErrorDetail)} Nothing is being spent. {can.launch ? "Fix the cause and launch again, or request a revision." : ""}</p>}
      {waiting && <p className="text-sm text-muted-foreground">{detail.isAssignee ? "Prepared. It can be launched by your Manager once this task is approved." : "This campaign can be launched once the task is approved."}</p>}
      {campaign && !account && (can.launch || can.pause || can.resume) && <p role="alert" className="text-sm text-destructive">The {adProviderName(campaign.provider)} account is not connected. The Super Admin connects it in API settings.</p>}
      {campaign && campaign.launchedAt && (
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
          {[["Spent", money(campaign.totals.spend, currency)], ["Impressions", figure(campaign.totals.impressions)], ["Clicks", figure(campaign.totals.clicks)], ["Leads in Lead Desk", figure(campaign.totals.leads)], ["Cost per lead", costPerLead(campaign.totals.spend, campaign.totals.leads, currency)]].map(([title, value]) => (
            <div key={title} className="rounded-md bg-muted px-3 py-2"><dt className="text-xs text-muted-foreground">{title}</dt><dd className="font-semibold">{value}</dd></div>
          ))}
        </dl>
      )}
      {campaign?.launchedAt&&campaign.provider==="google"&&!campaign.draft?.advanced?.channel&&detail.can?.requestBudget&&<Terms id={taskId}/>}
      {campaign?.launchedAt && <p className="text-xs text-muted-foreground">Launched {when(campaign.launchedAt)} · figures {campaign.syncedAt ? `read ${when(campaign.syncedAt)}` : "not read yet"} (last 30 days)</p>}
      <div className="flex flex-wrap gap-2">
        {can.launch && <Button type="button" disabled={run.isPending || !account} onClick={() => setAsking("launch")}>{campaign?.status === "draft" ? "Launch campaign" : "Launch again"}</Button>}
        {can.pause && <Button type="button" variant="outline" disabled={run.isPending || !account} onClick={() => setAsking("pause")}>Pause campaign</Button>}
        {can.resume && <Button type="button" disabled={run.isPending || !account} onClick={() => setAsking("resume")}>Resume campaign</Button>}
      </div>
      {campaign && <BudgetRequest taskId={taskId} current={campaign.draft?.dailyBudget ?? 0} currency={currency} request={detail.budgetRequest ?? null} canRequest={can.requestBudget === true} canDecide={can.decideBudget === true} />}
      <AlertDialog open={asking !== null} onOpenChange={(open) => { if (!open && !run.isPending) setAsking(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{asking ? CONFIRM[asking].title : ""}</AlertDialogTitle>
            <AlertDialogDescription>{asking ? CONFIRM[asking].body(budget) : ""}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={run.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={run.isPending} onClick={(e) => { e.preventDefault(); if (asking) run.mutate(asking); }}>{run.isPending ? "Working…" : asking ? CONFIRM[asking].action : ""}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
