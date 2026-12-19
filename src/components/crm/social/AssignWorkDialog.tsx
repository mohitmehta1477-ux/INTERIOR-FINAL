import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toText } from "@/lib/checked";
import { SOCIAL_WORK_TYPES, socialWorkApi, type SocialBoard } from "@/lib/crm/social";
import { SOCIAL_UPLOAD_ACCEPT, limitsText, sendFile, socialUploadApi, socialUploadTransport, uploadProblem } from "@/lib/crm/social-upload";
import { field, label, onError, select } from "./shared";

interface Step {
  key: number;
  title: string;
  afterPrevious: boolean;
}
const CLOSED = ["approved", "scheduled", "published", "completed"];

/** Head / Manager: one brief for one or several employees, with an optional video shoot, steps, a task to wait for and reference files. */
export function AssignWorkDialog({ board, open, onOpenChange, onAssigned }: { board: SocialBoard; open: boolean; onOpenChange: (open: boolean) => void; onAssigned: () => Promise<void> }) {
  const [assignees, setAssignees] = useState<string[]>([]);
  const [needsShoot, setNeedsShoot] = useState(false);
  const [category, setCategory] = useState("social_media");
  const [workType, setWorkType] = useState("");
  const isAd = workType === "ad_campaign";
  const [steps, setSteps] = useState<Step[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [progress, setProgress] = useState("");
  const limits = useQuery({ queryKey: ["social-upload-limits"], queryFn: socialUploadApi.limits, staleTime: 60000, enabled: open });
  const people = board.people.filter((p) => p.id !== board.userId);
  const videographers = people.toSorted((a, b) => Number(/videograph/i.test(b.designation)) - Number(/videograph/i.test(a.designation)));
  const waitable = board.tasks.filter((t) => !CLOSED.includes(t.status));
  const reset = () => { setCategory("social_media"); setWorkType(""); setAssignees([]); setNeedsShoot(false); setSteps([]); setFiles([]); };
  const create = useMutation({
    mutationFn: async (form: FormData) => {
      const text = (name: string) => toText(form.get(name) ?? "").trim();
      const blocked = limits.data ? files.map((file) => uploadProblem(file, limits.data)).find(Boolean) : null;
      if (blocked) throw new Error(blocked);
      const created = await socialWorkApi.create({
        title: text("title"), category: isAd ? "marketing" : category, workType, priority: text("priority"), instructions: text("instructions"), target: Number(text("target")),
        assigneeIds: assignees, startAt: new Date(text("startAt")).toISOString(), deadline: new Date(text("deadline")).toISOString(),
        needsShoot, ...(needsShoot ? { videographerId: text("videographerId"), shootLocation: text("shootLocation") } : {}),
        ...(text("blockedBy") ? { blockedBy: text("blockedBy") } : {}),
        subtasks: steps.filter((s) => s.title.trim()).map((s) => ({ title: s.title.trim(), afterPrevious: s.afterPrevious })),
      });
      // Each employee's task carries its own copy of the reference files.
      let failed = 0;
      const total = created.ids.length * files.length;
      let number = 0;
      for (const id of created.ids) for (const file of files) {
        number += 1;
        const step = `Uploading reference file ${number} of ${total}: ${file.name}`;
        setProgress(step);
        await sendFile(socialUploadTransport, { taskId: id, kind: "brief", file, signal: new AbortController().signal, onProgress: (sent) => setProgress(`${step} · ${Math.floor((sent / file.size) * 100)}%`) }).catch(() => { failed += 1; });
      }
      setProgress("");
      return { count: created.ids.length, failed };
    },
    onSuccess: async ({ count, failed }) => {
      onOpenChange(false);
      reset();
      await onAssigned();
      if (failed) toast.error(`Work assigned, but ${failed} reference file${failed === 1 ? "" : "s"} could not be attached. Open the task and add them under Reference files.`);
      else toast.success(count === 1 ? "Task assigned" : `${count} tasks assigned`);
    },
    onError,
  });
  const toggle = (id: string) => setAssignees((list) => (list.includes(id) ? list.filter((v) => v !== id) : [...list, id]));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Assign creative work</DialogTitle>
          <DialogDescription>Each chosen employee gets their own task, so everyone submits and is reviewed separately.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); create.mutate(new FormData(e.currentTarget)); }}>
          <label className={field}>Task title<Input name="title" required minLength={3} maxLength={200} /></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={field}>Work category<select name="category" className={select} value={isAd ? "marketing" : category} disabled={isAd} onChange={(e) => setCategory(e.target.value)}><option value="social_media">Social Media</option><option value="marketing">Marketing</option></select></label>
            <label className={field}>Work type<select name="workType" required value={workType} onChange={(e) => setWorkType(e.target.value)} className={select}><option value="" disabled>Select work type</option>{SOCIAL_WORK_TYPES.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
            <label className={field}>Priority<select name="priority" className={select} defaultValue="medium">{["low", "medium", "high", "urgent"].map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></label>
          </div>
          {isAd && <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">An ad campaign is Marketing work. The employee prepares the Meta or Google campaign on this task; after you approve it, you launch it from the task.</p>}
          <fieldset className="grid gap-2">
            <legend className="text-sm font-medium">Assign to</legend>
            {!people.length && <p className="text-sm text-muted-foreground">No one else is in this team yet. HR adds employees from Add employee.</p>}
            <p className="text-xs text-muted-foreground">Someone missing? The list shows active employees of this team {board.isHead ? "" : "who report to you "}in HRMS. HR sets the person's team, position (for example Social Media Executive) and reporting head there.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {people.map((p) => (
                <label key={p.id} className="flex items-start gap-2 rounded-md border p-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={assignees.includes(p.id)} onChange={() => toggle(p.id)} />
                  <span className="min-w-0 truncate">{p.name} · {p.designation || "No position set"}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className={field}>Start date & time<Input name="startAt" type="datetime-local" required /></label>
            <label className={field}>Deadline<Input name="deadline" type="datetime-local" required /></label>
            <label className={field}>Target units<Input name="target" type="number" min={1} max={10000} defaultValue={1} required /></label>
          </div>
          <label className={field}>Instructions & references<Textarea name="instructions" required minLength={3} maxLength={8000} /></label>
          <label className={field}>Reference files (optional)<Input type="file" multiple accept={SOCIAL_UPLOAD_ACCEPT} onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 5))} /><span className="text-xs font-normal text-muted-foreground">Up to 5 files. {limits.data ? limitsText(limits.data) : ""} They upload after you press Assign; keep this window open until they finish.</span></label>
          {progress && <p role="status" className="text-sm text-muted-foreground">{progress}</p>}
          <div className="grid gap-3 rounded-lg border p-3">
            <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={needsShoot} onChange={(e) => setNeedsShoot(e.target.checked)} />A video shoot is needed first</label>
            {needsShoot && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={field}>Videographer<select name="videographerId" required className={select}><option value="">Select the person who shoots</option>{videographers.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.designation || "No position set"}</option>)}</select></label>
                <label className={field}>Shoot location<Input name="shootLocation" maxLength={300} /></label>
                <p className="text-xs text-muted-foreground sm:col-span-2">The employee can start only after the Videographer hands over the raw footage.</p>
              </div>
            )}
          </div>
          <label className={field}>Wait for another task (optional)<select name="blockedBy" className={select}><option value="">Can start straight away</option>{waitable.map((t) => <option key={t.id} value={t.id}>{t.title} · {t.assignee}</option>)}</select><span className="text-xs font-normal text-muted-foreground">This work starts only after the chosen task is approved.</span></label>
          <fieldset className="grid gap-2">
            <legend className="text-sm font-medium">Steps (optional)</legend>
            {steps.map((step, index) => (
              <div key={step.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                <div className="grid gap-1">
                  <Input aria-label={`Step ${index + 1}`} value={step.title} maxLength={200} placeholder={`Step ${index + 1}`} onChange={(e) => setSteps((list) => list.map((s) => (s.key === step.key ? { ...s, title: e.target.value } : s)))} />
                  {index > 0 && <label className="flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={step.afterPrevious} onChange={(e) => setSteps((list) => list.map((s) => (s.key === step.key ? { ...s, afterPrevious: e.target.checked } : s)))} />Only after the earlier steps are done</label>}
                </div>
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove step ${index + 1}`} onClick={() => setSteps((list) => list.filter((s) => s.key !== step.key))}><Trash2 className="size-4" /></Button>
              </div>
            ))}
            {steps.length < 30 && <div><Button type="button" variant="outline" size="sm" onClick={() => setSteps((list) => [...list, { key: (list.at(-1)?.key ?? 0) + 1, title: "", afterPrevious: false }])}><Plus className="size-4" />Add step</Button></div>}
          </fieldset>
          <Button disabled={create.isPending || !assignees.length}>{create.isPending ? "Assigning…" : assignees.length > 1 ? `Assign to ${assignees.length} employees` : "Assign task"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
