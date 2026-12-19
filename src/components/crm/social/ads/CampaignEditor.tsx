import { AdvancedAds } from "./AdvancedAds";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { adsApi, type AdCampaignDetail, type AdDraft, type AdLocation, type AdProvider, type GoogleDraft, type MetaDraft } from "@/lib/crm/social-ads";
import { field, onError, select } from "../shared";
import { AD_PROVIDER_NAMES, MATCH_OPTIONS, META_CATEGORY_OPTIONS, META_CTA_OPTIONS, adFailureText, blankGoogle, blankMeta, switchProvider } from "./ads-text";

const hint = "text-xs font-normal text-muted-foreground";
const toLines = (text: string) => text.split("\n");
const longLines = (list: string[], max: number) => list.filter((line) => line.trim().length > max).length;
const number = (text: string) => { const n = Number(text); return Number.isFinite(n) && n > 0 ? n : 0; };

function Locations({ taskId, provider, accountId, chosen, onChange }: { taskId: string; provider: AdProvider; accountId: string; chosen: AdLocation[]; onChange: (next: AdLocation[]) => void }) {
  const [q, setQ] = useState("");
  const search = useMutation({ mutationFn: () => adsApi.locations({ taskId, provider, q: q.trim(), ...(accountId ? { accountId } : {}) }), onError });
  const found = search.data;
  return (
    <fieldset className="grid gap-2">
      <legend className="text-sm font-medium">Where the ad is shown</legend>
      {chosen.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {chosen.map((place) => (
            <li key={place.id} className="flex items-center gap-1 rounded-full border bg-muted px-3 py-1 text-sm">
              <span>{place.name}</span>
              <button type="button" aria-label={`Remove ${place.name}`} onClick={() => onChange(chosen.filter((p) => p.id !== place.id))}><X className="size-3.5" /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <Input aria-label="Search a city, state or country" placeholder="Type a city, state or country" value={q} maxLength={80} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (q.trim().length >= 2) search.mutate(); } }} />
        <Button type="button" variant="outline" disabled={search.isPending || q.trim().length < 2 || chosen.length >= 10} onClick={() => search.mutate()}>{search.isPending ? "Searching…" : "Search"}</Button>
      </div>
      {found && !found.ok && <p role="alert" className="text-sm text-destructive">{adFailureText(found.reason, found.detail)}</p>}
      {found?.ok && found.items.length === 0 && <p className={hint}>No place found. Try another spelling.</p>}
      {found?.ok && found.items.length > 0 && (
        <ul className="grid gap-1">
          {found.items.filter((item) => !chosen.some((p) => p.id === item.id)).map((item) => (
            <li key={item.id}><Button type="button" variant="ghost" size="sm" className="h-auto w-full justify-start py-1.5 text-left" disabled={chosen.length >= 10} onClick={() => onChange([...chosen, { id: item.id, name: item.name, country: item.country ?? "" }])}>+ {item.name}</Button></li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}

function MetaFields({ taskId, draft, set, detail, pages }: { taskId: string; draft: MetaDraft; set: (changes: Partial<MetaDraft>) => void; detail: AdCampaignDetail; pages: { id: string; name: string }[] }) {
  const forms = useQuery({ queryKey: ["ads-forms", taskId, draft.accountId ?? "", draft.pageId], queryFn: () => adsApi.forms({ taskId, pageId: draft.pageId, ...(draft.accountId ? { accountId: draft.accountId } : {}) }), enabled: draft.objective === "leads" && draft.pageId !== "", staleTime: 60000 });
  const images = detail.images ?? [];
  const special = draft.specialCategory !== "" && draft.specialCategory !== "none" && draft.specialCategory !== "social_issues";
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={field}>What the campaign is for<select className={select} value={draft.objective} onChange={(e) => set({ objective: e.target.value === "traffic" ? "traffic" : "leads" })}><option value="leads">Leads through a Facebook / Instagram form</option><option value="traffic">Visits to a web page</option></select></label>
        <label className={field}>Facebook Page<select className={select} value={draft.pageId} onChange={(e) => set({ pageId: e.target.value, leadFormId: "", leadFormName: "" })}><option value="">Select the Page</option>{pages.map((page) => <option key={page.id} value={page.id}>{page.name}</option>)}</select></label>
      </div>
      <label className={field}>Special ad category
        <select className={select} value={draft.specialCategory} onChange={(e) => set({ specialCategory: e.target.value })}><option value="" disabled>Does this ad belong to one of these?</option>{META_CATEGORY_OPTIONS.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select>
        <span className={hint}>Meta asks this for every ad and checks the answer. Ask your Manager if you are not sure.{special ? " For this category Meta does not allow choosing age or gender, so the ad goes to all adults." : ""}</span>
      </label>
      {draft.objective === "leads" && (
        <label className={field}>Lead form
          <select className={select} value={draft.leadFormId} disabled={!draft.pageId || forms.isPending} onChange={(e) => set({ leadFormId: e.target.value, leadFormName: forms.data?.items.find((f) => f.id === e.target.value)?.name ?? "" })}>
            <option value="">{!draft.pageId ? "Choose the Page first" : forms.isPending ? "Reading forms…" : "Select the form"}</option>
            {draft.leadFormId && !forms.data?.items.some((f) => f.id === draft.leadFormId) && <option value={draft.leadFormId}>{draft.leadFormName || draft.leadFormId}</option>}
            {forms.data?.items.map((form) => <option key={form.id} value={form.id}>{form.name}</option>)}
          </select>
          <span className={hint}>Forms are made in Meta (Page → Instant forms). Answers arrive in Lead Desk marked with this campaign.</span>
          {forms.data && !forms.data.ok && <span role="alert" className="text-xs font-normal text-destructive">{adFailureText(forms.data.reason, forms.data.detail)}</span>}
          {forms.data?.ok && forms.data.items.length === 0 && <span className="text-xs font-normal text-destructive">This Page has no lead form yet.</span>}
        </label>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={field}>Youngest age<Input type="number" min={18} max={65} disabled={special} value={draft.ageMin} onChange={(e) => set({ ageMin: Math.round(number(e.target.value)) })} /></label>
        <label className={field}>Oldest age<Input type="number" min={18} max={65} disabled={special} value={draft.ageMax} onChange={(e) => set({ ageMax: Math.round(number(e.target.value)) })} /></label>
        <label className={field}>Gender<select className={select} disabled={special} value={draft.gender} onChange={(e) => set({ gender: e.target.value === "male" ? "male" : e.target.value === "female" ? "female" : "all" })}><option value="all">Everyone</option><option value="female">Women</option><option value="male">Men</option></select></label>
      </div>
      <label className={field}>Ad text<Textarea value={draft.primaryText} maxLength={2000} onChange={(e) => set({ primaryText: e.target.value })} /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={field}>Headline<Input value={draft.headline} maxLength={60} onChange={(e) => set({ headline: e.target.value })} /></label>
        <label className={field}>Small line under the headline (optional)<Input value={draft.description} maxLength={60} onChange={(e) => set({ description: e.target.value })} /></label>
        <label className={field}>Button text<select className={select} value={draft.cta} onChange={(e) => set({ cta: e.target.value })}>{META_CTA_OPTIONS.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
        <label className={field}>Ad image
          <select className={select} value={draft.imageFileId} onChange={(e) => set({ imageFileId: e.target.value })}><option value="">Select an image</option>{images.map((file) => <option key={file.id} value={file.id}>{file.name}</option>)}</select>
          <span className={hint}>{images.length ? "JPG or PNG files uploaded to this task." : "Upload a JPG or PNG to this task above, then choose it here."}</span>
        </label>
      </div>
    </>
  );
}

function GoogleFields({ draft, set }: { draft: GoogleDraft; set: (changes: Partial<GoogleDraft>) => void }) {
  const lists: { key: "headlines" | "descriptions" | "keywords"; title: string; help: string; max: number; rows: number }[] = [
    { key: "headlines", title: "Headlines", help: "One per line, 3 to 15, up to 30 characters each. Google mixes them.", max: 30, rows: 5 },
    { key: "descriptions", title: "Descriptions", help: "One per line, 2 to 4, up to 90 characters each.", max: 90, rows: 3 },
    { key: "keywords", title: "Keywords", help: "One search phrase per line, up to 50.", max: 80, rows: 5 },
  ];
  return (
    <>
      <p className={hint}>A Google Search campaign: text ads shown to people searching for these keywords.</p>
      {lists.map((list) => {
        const over = longLines(draft[list.key], list.max);
        return (
          <label key={list.key} className={field}>{list.title}
            <Textarea rows={list.rows} value={draft[list.key].join("\n")} onChange={(e) => set({ [list.key]: toLines(e.target.value) })} />
            <span className={over ? "text-xs font-normal text-destructive" : hint}>{over ? `${over} line${over === 1 ? " is" : "s are"} longer than ${list.max} characters.` : list.help}</span>
          </label>
        );
      })}
      <label className={field}>How keywords match searches<select className={select} value={draft.keywordMatch} onChange={(e) => set({ keywordMatch: MATCH_OPTIONS.find(([value]) => value === e.target.value)?.[0] ?? "phrase" })}>{MATCH_OPTIONS.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={draft.notPolitical} onChange={(e) => set({ notPolitical: e.target.checked })} /><span>I confirm this campaign is not political advertising. <span className="text-muted-foreground">Google requires this statement for every campaign.</span></span></label>
    </>
  );
}

/** Whether any line is longer than the platform allows; such a draft is not sent to the server. */
function tooLong(draft: AdDraft) {
  return draft.provider === "google" && (longLines(draft.headlines, 30) > 0 || longLines(draft.descriptions, 90) > 0 || longLines(draft.keywords, 80) > 0);
}

/** The assigned employee prepares the campaign here. Saving stores it in the CRM only; nothing goes to Meta or Google. */
export function CampaignEditor({ taskId, detail, onSaved }: { taskId: string; detail: AdCampaignDetail; onSaved: () => void }) {
  const qc = useQueryClient();
  const connected = (detail.accounts ?? []).map((account) => account.provider);
  const [draft, setDraft] = useState<AdDraft>(() => detail.campaign?.draft ?? (connected.includes("meta") && !connected.includes("google") ? blankMeta() : blankGoogle()));
  // With several accounts of a platform connected, the campaign names the one it runs from; otherwise the only one is used.
  const copies=useQuery({queryKey:["ads-campaigns"],queryFn:adsApi.list,enabled:!detail.campaign});
  const duplicate=useMutation({mutationFn:adsApi.campaign,onError,onSuccess:r=>{
    const src=r.campaign?.draft;
    if(!src)return;
    const next={...src,name:(src.name+" copy").slice(0,120),dailyBudget:0,startDate:"",endDate:"",advanced:{...src.advanced,cards:[],pause:false}};
    setDraft(next.provider==="meta"?{...next,imageFileId:""}:next);
    toast.success("Draft copied. Review targeting, dates, files and budget before submitting.");
  }});
  const choices = (detail.accounts ?? []).filter((account) => account.provider === draft.provider);
  const account = choices.find((a) => a.accountId === draft.accountId) ?? choices[0];
  const currency = account?.currency ?? "";
  const pages = account?.pages ?? detail.pages ?? [];
  const save = useMutation({
    mutationFn: () => adsApi.save({ taskId, draft:{...draft,accountId:account?.accountId??draft.accountId} }),
    onSuccess: async (done) => {
      await qc.invalidateQueries({ queryKey: ["ads-campaign", taskId] });
      await qc.invalidateQueries({ queryKey: ["ads-campaigns"] });
      if (done.problems.length) toast.message("Saved. Still to fill in before you can submit:", { description: done.problems.join(" ") });
      else { toast.success("Campaign saved. Submit it for approval when you are ready."); onSaved(); }
    },
    onError,
  });
  const common = (changes: Partial<Pick<AdDraft, "name" | "dailyBudget" | "startDate" | "endDate" | "locations" | "landingUrl" | "useEnquiryForm">>) => setDraft((d) => ({ ...d, ...changes }));
  const needsLink = draft.provider === "google" || draft.objective === "traffic";
  return (
    <form className="grid gap-4" aria-label="Campaign details" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">Platform</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {(["google", "meta"] as const).map((provider) => (
            <label key={provider} className="flex items-start gap-2 rounded-md border p-3 text-sm">
              <input type="radio" name="ad-provider" className="mt-1" aria-label={AD_PROVIDER_NAMES[provider]} checked={draft.provider === provider} onChange={() => setDraft((d) => switchProvider(d, provider))} />
              <span><span className="font-medium">{AD_PROVIDER_NAMES[provider]}</span><span className="block text-xs text-muted-foreground">{connected.includes(provider) ? (detail.accounts ?? []).filter((a) => a.provider === provider).map((a) => a.accountName).join(", ") : "Not connected yet. The Super Admin connects it in API settings."}</span></span>
            </label>
          ))}
        </div>
      </fieldset>
      {choices.length > 1 && (
        <label className={field}>Ad account
          <select className={select} value={account?.accountId ?? ""} onChange={(e) => setDraft((d) => (d.provider === "meta" ? { ...d, advanced:undefined,accountId: e.target.value, pageId: "", leadFormId: "", leadFormName: "" } : { ...d, advanced:undefined,accountId: e.target.value }))}>{choices.map((a) => <option key={a.accountId ?? a.accountName} value={a.accountId ?? ""}>{a.accountName}{a.currency ? ` · ${a.currency}` : ""}</option>)}</select>
          <span className={hint}>The account this campaign is launched from and billed to.</span>
        </label>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={field}>Campaign name<Input value={draft.name} maxLength={120} onChange={(e) => common({ name: e.target.value })} /></label>
        <label className={field}>Daily budget{currency ? ` (${currency})` : ""}<Input type="number" min={0} step="0.01" value={draft.dailyBudget || ""} onChange={(e) => common({ dailyBudget: number(e.target.value) })} /></label>
        <label className={field}>Start date<Input type="date" value={draft.startDate} onChange={(e) => common({ startDate: e.target.value })} /></label>
        <label className={field}>End date (optional)<Input type="date" value={draft.endDate} onChange={(e) => common({ endDate: e.target.value })} /><span className={hint}>Without an end date it runs until the Manager pauses it.</span></label>
      </div>
      {connected.includes(draft.provider) ? <Locations key={draft.provider} taskId={taskId} provider={draft.provider} accountId={account?.accountId ?? ""} chosen={draft.locations} onChange={(locations) => common({ locations })} /> : <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">Locations{draft.provider === "meta" ? ", Pages and lead forms" : ""} can be chosen once the Super Admin has connected the {AD_PROVIDER_NAMES[draft.provider]} account in API settings.</p>}
      {draft.provider === "meta" ? <MetaFields taskId={taskId} draft={draft} detail={detail} pages={pages} set={(changes) => setDraft((d) => (d.provider === "meta" ? { ...d, ...changes } : d))} /> : <GoogleFields draft={draft} set={(changes) => setDraft((d) => (d.provider === "google" ? { ...d, ...changes } : d))} />}
      {needsLink && (
        <fieldset className="grid gap-2">
          <legend className="text-sm font-medium">Page the ad opens</legend>
          <label className="flex items-start gap-2 text-sm"><input type="radio" name="ad-landing" className="mt-1" checked={draft.useEnquiryForm} onChange={() => common({ useEnquiryForm: true })} /><span>The CRM enquiry form <span className="text-muted-foreground">— enquiries arrive in Lead Desk marked with this campaign.</span></span></label>
          <label className="flex items-start gap-2 text-sm"><input type="radio" name="ad-landing" className="mt-1" checked={!draft.useEnquiryForm} onChange={() => common({ useEnquiryForm: false })} /><span>Another page <span className="text-muted-foreground">— its enquiries are not marked in Lead Desk.</span></span></label>
          {!draft.useEnquiryForm && <Input aria-label="Page address" type="url" placeholder="https://" value={draft.landingUrl} maxLength={1000} onChange={(e) => common({ landingUrl: e.target.value })} />}
        </fieldset>
      )}
      {!detail.campaign&&<label className={field}>Copy settings from another campaign<select className={select} value="" disabled={duplicate.isPending} onChange={e=>{if(e.target.value&&window.confirm("Replace this unsaved draft?"))duplicate.mutate(e.target.value)}}><option value="">Choose a campaign</option>{copies.data?.campaigns.filter(c=>c.prepared&&c.taskId!==taskId).map(c=><option value={c.taskId} key={c.taskId}>{c.name}</option>)}</select></label>}
      <AdvancedAds key={draft.provider+account?.accountId} taskId={taskId} accountId={account?.accountId} draft={draft} detail={detail} change={patch=>setDraft(old=>({...old,advanced:{...old.advanced,...patch}}))} />
      <div className="flex flex-wrap items-center gap-3"><Button disabled={save.isPending || tooLong(draft)}>{save.isPending ? "Saving…" : "Save campaign"}</Button><span className={hint}>Saving does not start the ad. It starts only when the Manager launches it after approval.</span></div>
    </form>
  );
}
