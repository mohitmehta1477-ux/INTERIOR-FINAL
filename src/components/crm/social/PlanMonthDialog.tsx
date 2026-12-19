import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SOCIAL_WORK_TYPES, socialWorkApi, type SocialBoard } from "@/lib/crm/social";
import { field, onError, select } from "./shared";

interface Row { key: number; title: string; assigneeId: string; category: string; workType: string; deadline: string; instructions: string }
const MAX_ROWS = 100;
const blank = (key: number): Row => ({ key, title: "", assigneeId: "", category: "social_media", workType: "", deadline: "", instructions: "" });
/** First and last day of a 'YYYY-MM' month, for the deadline picker. */
function monthDays(month: string): { first: string; last: string } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return null;
  const last = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate();
  return { first: `${month}-01`, last: `${month}-${String(last).padStart(2, "0")}` };
}
const monthName = (month: string) => (monthDays(month) ? new Date(`${month}-01T00:00:00Z`).toLocaleString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }) : "the month");

/** Head / Manager: the month's tasks entered as a list and assigned together. Each row becomes an ordinary task. */
export function PlanMonthDialog({ board, month: initial, open, onOpenChange, onPlanned }: { board: SocialBoard; month: string; open: boolean; onOpenChange: (open: boolean) => void; onPlanned: () => Promise<void> }) {
  const qc = useQueryClient();
  const [picked, setPicked] = useState("");
  const [rows, setRows] = useState<Row[]>([blank(1)]);
  const month = picked || initial;
  const days = monthDays(month);
  const people = board.people.filter((p) => p.id !== board.userId);
  // An ad campaign is always Marketing work.
  const edit = (key: number, change: Partial<Row>) => setRows((list) => list.map((r) => { if (r.key !== key) return r; const next = { ...r, ...change }; return next.workType === "ad_campaign" ? { ...next, category: "marketing" } : next; }));
  const nextKey = (list: Row[]) => (list.at(-1)?.key ?? 0) + 1;
  const save = useMutation({
    mutationFn: () => socialWorkApi.planMonth({ month, tasks: rows.map((r) => ({ title: r.title.trim(), category: r.category, workType: r.workType, instructions: r.instructions.trim(), assigneeId: r.assigneeId, deadline: r.deadline })) }),
    onSuccess: async (result) => {
      onOpenChange(false);
      setRows([blank(1)]);
      setPicked("");
      await qc.invalidateQueries({ queryKey: ["social-monthly"] });
      await onPlanned();
      toast.success(`${result.created} task${result.created === 1 ? "" : "s"} assigned for ${monthName(month)}`);
    },
    onError,
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Plan the month</DialogTitle>
          <DialogDescription>List the month's tasks and assign them together. Every row becomes a normal task the employee starts, submits and gets reviewed as usual. You can come back and add more tasks at any time during the month.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" aria-label="Month plan" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <label className={`${field} sm:max-w-56`}>Month<Input type="month" required value={month} onChange={(e) => { setPicked(e.target.value); setRows((list) => list.map((r) => ({ ...r, deadline: "" }))); }} /></label>
          {!people.length && <p className="text-sm text-muted-foreground">No one reports to you in this team yet. HR adds employees from Add employee.</p>}
          <ol className="grid gap-3">
            {rows.map((row, index) => (
              <li key={row.key}>
                <fieldset className="grid gap-3 rounded-xl border p-3">
                  <legend className="px-1 text-sm font-medium">Task {index + 1}</legend>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className={field}>Task title<Input required minLength={3} maxLength={200} value={row.title} onChange={(e) => edit(row.key, { title: e.target.value })} /></label>
                    <label className={field}>Assigned employee<select required className={select} value={row.assigneeId} onChange={(e) => edit(row.key, { assigneeId: e.target.value })}><option value="">Select employee</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.designation ? ` · ${p.designation}` : ""}</option>)}</select></label>
                    <label className={field}>Category<select className={select} value={row.category} onChange={(e) => edit(row.key, { category: e.target.value })}><option value="social_media">Social Media</option><option value="marketing">Marketing</option></select></label>
                    <label className={field}>Work type<select required className={select} value={row.workType} onChange={(e) => edit(row.key, { workType: e.target.value })}><option value="" disabled>Select work type</option>{SOCIAL_WORK_TYPES.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
                    <label className={field}>Deadline<Input type="date" required {...(days ? { min: days.first, max: days.last } : {})} value={row.deadline} onChange={(e) => edit(row.key, { deadline: e.target.value })} /></label>
                  </div>
                  <label className={field}>Instructions<Textarea required minLength={3} maxLength={8000} rows={2} value={row.instructions} onChange={(e) => edit(row.key, { instructions: e.target.value })} /></label>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" size="sm" disabled={rows.length >= MAX_ROWS} onClick={() => setRows((list) => { const at = list.findIndex((r) => r.key === row.key); return [...list.slice(0, at + 1), { ...row, key: nextKey(list) }, ...list.slice(at + 1)]; })}><Copy className="size-4" />Copy task {index + 1}</Button>
                    {rows.length > 1 && <Button type="button" variant="ghost" size="sm" onClick={() => setRows((list) => list.filter((r) => r.key !== row.key))}><Trash2 className="size-4" />Remove task {index + 1}</Button>}
                  </div>
                </fieldset>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" disabled={rows.length >= MAX_ROWS} onClick={() => setRows((list) => [...list, blank(nextKey(list))])}><Plus className="size-4" />Add another task</Button>
            <span className="text-xs text-muted-foreground">Up to {MAX_ROWS} tasks at a time. Deadlines are the end of the chosen day.</span>
          </div>
          <Button disabled={save.isPending}>{save.isPending ? "Assigning…" : `Assign ${rows.length} task${rows.length === 1 ? "" : "s"} for ${monthName(month)}`}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
