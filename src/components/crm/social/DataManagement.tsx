import {Bin} from "../social/Studio";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { socialWorkApi } from "@/lib/crm/social";
import { refusalText, socialAdminApi, type AdminDeleteResult } from "@/lib/crm/social-admin";
import { fileSizeText } from "@/lib/crm/social-upload";
import { label, statusText, when } from "./shared";

const KINDS = [["tasks", "Tasks & monthly plans"], ["publications", "Publishing records"], ["files", "Media files"]] as const;
type Kind = (typeof KINDS)[number][0];
interface Row { key: string; title: string; detail: string; note: string; held: string | null }
const WORD = "DELETE";

/** Super Admin only: pick wrong, demo or test records and remove them from the CRM. Nothing here reaches a platform:
 * live posts and running ads stay as they are, and Lead Desk leads and employee accounts are never removed. */
export function DataManagement({ onChanged }: { onChanged: () => Promise<void> }) {
  const qc = useQueryClient();
  const [kind, setKind] = useState<Kind>("tasks");
  const [month, setMonth] = useState("");
  const [find, setFind] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<AdminDeleteResult | null>(null);
  const data = useQuery({ queryKey: ["social-admin", month], queryFn: () => socialAdminApi.data(month) });
  const library = useQuery({ queryKey: ["social-library"], queryFn: socialWorkApi.library, enabled: kind === "files" });
  const rows: Row[] = kind === "tasks"
    ? (data.data?.tasks ?? []).map((t) => ({ key: t.id, title: t.title, detail: `${label(t.category)} · ${statusText(t.status)} · ${t.assignee ?? "Former employee"} · due ${when(t.deadline)}`, note: [t.files ? `${t.files} file${t.files === 1 ? "" : "s"}` : "", t.posts ? `${t.posts} publishing record${t.posts === 1 ? "" : "s"}` : "", t.campaign ? `campaign “${t.campaign.name}” (${label(t.campaign.status)})` : ""].filter(Boolean).join(" · "), held: t.blockText }))
    : kind === "publications"
      ? (data.data?.publications ?? []).map((p) => ({ key: `${p.taskId}:${p.platform}`, title: `${label(p.platform)} · ${p.title}`, detail: `${label(p.status)} · ${when(p.at)}`, note: p.url ?? "", held: null }))
      : (library.data?.files ?? []).map((f) => ({ key: f.id, title: f.name, detail: `${f.taskTitle} · ${label(f.kind)} · ${fileSizeText(f.size)} · ${when(f.createdAt)}`, note: f.uploadedBy ?? "", held: null }));
  const shown = rows.filter((row) => !find || `${row.title} ${row.detail}`.toLowerCase().includes(find.toLowerCase()));
  const free = shown.filter((row) => !row.held).map((row) => row.key);
  const chosen = picked.filter((key) => free.includes(key));
  const remove = useMutation({
    mutationFn: () => {
      if (kind === "tasks") return socialAdminApi.deleteTasks(chosen);
      if (kind === "files") return socialAdminApi.deleteFiles(chosen);
      return socialAdminApi.deletePublications(chosen.map((key) => { const [taskId = "", platform = ""] = key.split(":"); return { taskId, platform }; }));
    },
    onSuccess: async (done) => {
      await qc.invalidateQueries({queryKey:["studio","bin"]});
      setResult(done); setPicked([]); setAsking(false); setTyped("");
      await qc.invalidateQueries({ queryKey: ["social-admin"] });
      await onChanged();
      toast.success(`${done.deleted.length} removed${done.refused.length ? `, ${done.refused.length} kept` : ""}`);
    },
    onError: (error) => toast.error(error.message),
  });
  const nameOf = (key: string) => rows.find((row) => row.key === key)?.title ?? key;
  const pick = (next: Kind) => { setKind(next); setPicked([]); setResult(null); setFind(""); };
  const loading = kind === "files" ? library.isPending : data.isPending;
  const failed = kind === "files" ? library.error : data.error;
  return (
    <section className="grid gap-4" aria-label="Data management">
      <Bin/>
      <div className="panel grid grid-cols-[auto_minmax(0,1fr)] gap-3 p-4">
        <ShieldAlert className="size-5 text-destructive" aria-hidden />
        <div className="grid gap-1 text-sm">
          <p className="font-semibold">Remove wrong, demo or test records</p>
          <p className="text-muted-foreground">Tasks, attached campaigns and removed files are recoverable for 30 days. Separate publishing record removals are permanent. All removals are logged. Targets, dashboards and reports update by themselves. Posts already live on YouTube, Facebook or Instagram, ads at Meta or Google, Lead Desk leads and employee accounts are never touched. A running campaign or a post that is waiting or being sent must be stopped first.</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Kind of record">
        {KINDS.map(([key, title]) => <button type="button" key={key} aria-pressed={kind === key} className={kind === key ? "pill pill-active" : "pill"} onClick={() => pick(key)}>{title}</button>)}
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
        {kind !== "files" && <label className="grid gap-1 text-sm font-medium">Deadline month<Input type="month" value={month} onChange={(e) => { setMonth(e.target.value); setPicked([]); }} /></label>}
        <label className="grid gap-1 text-sm font-medium">Find<Input type="search" value={find} placeholder="Title, employee or status" onChange={(e) => setFind(e.target.value)} /></label>
      </div>
      {failed && <p role="alert" className="text-sm text-destructive">{failed.message}</p>}
      {loading && <p className="loading-state text-sm text-muted-foreground">Loading records…</p>}
      {!loading && !failed && shown.length === 0 && <p className="empty-state text-sm text-muted-foreground">Nothing to show here.</p>}
      {shown.length > 0 && (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <label className="inline-flex min-w-0 items-center gap-2 text-sm font-medium">
              <Checkbox checked={free.length > 0 && chosen.length === free.length} onCheckedChange={(on) => setPicked(on === true ? free : [])} aria-label="Select all shown" />
              <span className="truncate">Select all shown ({free.length})</span>
            </label>
            <Button type="button" variant="destructive" disabled={chosen.length === 0} onClick={() => { setTyped(""); setAsking(true); }}><Trash2 className="size-4" />Delete selected ({chosen.length})</Button>
          </div>
          <ul className="grid gap-2">
            {shown.map((row) => (
              <li key={row.key} className="panel grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 p-3">
                <Checkbox className="mt-1" disabled={Boolean(row.held)} checked={chosen.includes(row.key)} aria-label={`Select ${row.title}`} onCheckedChange={(on) => setPicked((list) => (on === true ? [...new Set([...list, row.key])] : list.filter((key) => key !== row.key)))} />
                <div className="min-w-0 text-sm">
                  <p className="truncate font-medium">{row.title}</p>
                  <p className="truncate text-muted-foreground">{row.detail}</p>
                  {row.note && <p className="truncate text-xs text-muted-foreground">{row.note}</p>}
                  {row.held && <p className="mt-1 text-xs font-medium text-destructive">Cannot be removed yet: {row.held}</p>}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {result && (
        <div className="panel grid gap-2 p-4 text-sm" role="status">
          <p className="font-semibold">{result.deleted.length} removed · {result.refused.length} kept</p>
          {result.refused.map((r) => <p key={r.id} className="text-muted-foreground">{r.title || nameOf(r.id)}: {refusalText(r.reason, r.text)}</p>)}
        </div>
      )}
      <AlertDialog open={asking} onOpenChange={(open) => { if (!remove.isPending) setAsking(open); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {chosen.length} {kind === "tasks" ? "task" : kind === "files" ? "file" : "publishing record"}{chosen.length === 1 ? "" : "s"}?</AlertDialogTitle>
            <AlertDialogDescription>
              {kind === "tasks" ? "Each task goes with its files, timeline, time entries, publishing records and prepared campaign. " : ""}This cannot be undone. Live posts and ads on the platforms stay as they are.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <label className="grid gap-1 text-sm font-medium">Type {WORD} to confirm<Input value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} /></label>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Keep</AlertDialogCancel>
            <Button type="button" variant="destructive" disabled={typed.trim() !== WORD || remove.isPending} onClick={() => remove.mutate()}>{remove.isPending ? "Deleting…" : "Confirm removal"}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
