import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";

import rateCard from "@/lib/crm/rate-card.json";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Rate = { c: string; a: string; d: string; r: number; u: string; n: string };
const CARD = rateCard as Rate[];

export interface ExecItem {
  service_id: null;
  name: string;
  description: string;
  rate: number;
  quantity: number;
  unit: string;
  amount: number;
  kind: "manual";
}

export interface ExecValues {
  items: ExecItem[];
  advanceAmount: number;
  notes: string | null;
  paymentType: "total" | "parts";
  partsCount: number;
  paymentSchedule: { stage: string; amount: number }[];
  gstEnabled: boolean;
  mode: "draft" | "submit";
}

export interface ExecInitial {
  items: ExecItem[];
  notes: string | null;
  stages: string[];
  gstEnabled: boolean;
}

const FIRST_STAGE = "Advance to start work";
const DEFAULT_STAGES = [FIRST_STAGE, ""];
const GST = 18;

const inr = (n: number) =>
  "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n || 0);

const uniq = (a: string[]) => Array.from(new Set(a));
const sel =
  "border-input bg-background h-9 w-full rounded-md border px-2 text-sm";

export function ExecutionQuotationDialog({
  open,
  onOpenChange,
  saving,
  onSubmit,
  initial,
  isHead = false,
  reviewMode = false,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  saving: boolean;
  onSubmit: (v: ExecValues) => void;
  initial?: ExecInitial | null;
  isHead?: boolean;
  /** Head reviewing a submitted quote: no new items, only rates/qty editable. */
  reviewMode?: boolean;
}) {
  const [cat, setCat] = useState("");
  const [area, setArea] = useState("");
  const [idx, setIdx] = useState("");
  const [rate, setRate] = useState(0);
  const [desc, setDesc] = useState("");
  const [qty, setQty] = useState(1);
  const [items, setItems] = useState<ExecItem[]>([]);
  const [stages, setStages] = useState<string[]>(DEFAULT_STAGES);
  const [notes, setNotes] = useState("");
  const [gst, setGst] = useState(true);

  useEffect(() => {
    if (!open) return;
    setItems(initial?.items ?? []);
    setStages(initial?.stages?.length ? [FIRST_STAGE, ...initial.stages.slice(1)] : DEFAULT_STAGES);
    setNotes(initial?.notes ?? "");
    setGst(initial?.gstEnabled ?? true);
  }, [open, initial]);

  const cats = useMemo(() => uniq(CARD.map((r) => r.c)), []);
  const areas = useMemo(() => uniq(CARD.filter((r) => r.c === cat).map((r) => r.a)), [cat]);
  const options = useMemo(
    () => CARD.map((r, i) => ({ r, i })).filter(({ r }) => r.c === cat && r.a === area),
    [cat, area],
  );
  const picked = idx === "" ? null : CARD[Number(idx)];

  const subtotal = items.reduce((s, i) => s + i.amount, 0);
  const gstAmount = gst ? Math.round((subtotal * GST) / 100) : 0;
  const total = subtotal + gstAmount;
  const parts = stages.length;
  // First part is always 30%; the rest split equally (last takes rounding).
  const first = parts === 1 ? total : Math.round(total * 0.3);
  const each = parts > 1 ? Math.round((total - first) / (parts - 1)) : 0;
  const schedule = stages.map((name, k) => ({
    stage: k === 0 ? FIRST_STAGE : name.trim(),
    amount: k === 0 ? first : k === parts - 1 ? total - first - each * (parts - 2) : each,
  }));
  const namesMissing = stages.some((n, k) => k > 0 && !n.trim());
  const pct = (a: number) => (total ? Math.round((a / total) * 100) : 0);

  const add = () => {
    if (!picked || qty <= 0) return;
    setItems((p) => [
      ...p,
      {
        service_id: null,
        name: picked.a.slice(0, 300),
        description: (desc.trim() || picked.d).slice(0, 600),
        rate,
        quantity: qty,
        unit: picked.u.slice(0, 30),
        amount: Math.round(rate * qty),
        kind: "manual",
      },
    ]);
    setIdx("");
    setRate(0);
    setDesc("");
    setQty(1);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Execution quotation</DialogTitle>
        </DialogHeader>

        {reviewMode && (
          <p className="bg-muted rounded-md px-3 py-2 text-xs">
            Review mode — naya item add nahi hoga, sirf existing items ki rate / quantity badal sakte ho.
            {!gst ? " Designer ne GST off maanga hai — approve karoge to bina GST jayegi." : ""}
          </p>
        )}
        <div className={reviewMode ? "hidden" : "grid gap-3 sm:grid-cols-2"}>
          <div>
            <Label>Work nature</Label>
            <select className={sel} value={cat} onChange={(e) => { setCat(e.target.value); setArea(""); setIdx(""); setDesc(""); }}>
              <option value="">Select…</option>
              {cats.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <Label>Area / item</Label>
            <select className={sel} value={area} disabled={!cat} onChange={(e) => { setArea(e.target.value); setIdx(""); setDesc(""); }}>
              <option value="">Select…</option>
              {areas.map((a) => <option key={a}>{a}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2">
            <Label>Description</Label>
            <select
              className={sel}
              value={idx}
              disabled={!area}
              onChange={(e) => {
                setIdx(e.target.value);
                const p = e.target.value === "" ? null : CARD[Number(e.target.value)];
                setRate(p?.r ?? 0);
                setDesc(p?.d ?? "");
              }}
            >
              <option value="">Select…</option>
              {options.map(({ r, i }) => (
                <option key={i} value={i}>
                  {r.d.length > 110 ? r.d.slice(0, 110) + "…" : r.d} — {r.r ? `${inr(r.r)}/${r.u}` : r.n || "rate fill karo"}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <Label>Description (auto-filled, editable)</Label>
            <Input
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="Item select karo — description apne aap bhar jayega"
            />
          </div>
          <div>
            <Label>Rate (₹/{picked?.u ?? "unit"})</Label>
            <Input type="number" min={0} value={rate} onChange={(e) => setRate(Number(e.target.value))} />
            {picked && !picked.r && picked.n ? (
              <p className="text-muted-foreground mt-1 text-xs">Note: {picked.n}</p>
            ) : null}
          </div>
          <div>
            <Label>Quantity</Label>
            <div className="flex gap-2">
              <Input type="number" min={0} step="any" value={qty} onChange={(e) => setQty(Number(e.target.value))} />
              <Button type="button" onClick={add} disabled={!picked || qty <= 0}>Add</Button>
            </div>
          </div>
        </div>

        {items.length > 0 && (
          <div className="border-border mt-2 overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-muted text-left text-xs">
                <tr><th className="p-2">Item</th><th className="p-2">Qty</th><th className="p-2">Rate</th><th className="p-2 text-right">Amount</th><th /></tr>
              </thead>
              <tbody>
                {items.map((it, k) => (
                  <tr key={k} className="border-border border-t">
                    <td className="p-2">
                      <p className="font-medium">{it.name}</p>
                      {it.description ? <p className="text-muted-foreground text-xs">{it.description}</p> : null}
                    </td>
                    <td className="p-2 whitespace-nowrap">
                      {reviewMode ? (
                        <Input type="number" min={0} step="any" className="h-8 w-20" value={it.quantity}
                          onChange={(e) => { const v = Number(e.target.value); setItems((p) => p.map((x, j) => j === k ? { ...x, quantity: v, amount: Math.round(v * x.rate) } : x)); }} />
                      ) : <>{it.quantity} {it.unit}</>}
                    </td>
                    <td className="p-2">
                      {reviewMode ? (
                        <Input type="number" min={0} className="h-8 w-24" value={it.rate}
                          onChange={(e) => { const v = Number(e.target.value); setItems((p) => p.map((x, j) => j === k ? { ...x, rate: v, amount: Math.round(v * x.quantity) } : x)); }} />
                      ) : inr(it.rate)}
                    </td>
                    <td className="p-2 text-right">{inr(it.amount)}</td>
                    <td className="p-2">
                      {!reviewMode && <button type="button" aria-label="Remove" onClick={() => setItems((p) => p.filter((_, j) => j !== k))}>
                        <Trash2 className="text-muted-foreground h-4 w-4" />
                      </button>}
                    </td>
                  </tr>
                ))}
                <tr className="border-border border-t font-medium">
                  <td className="p-2" colSpan={3}>Subtotal{gst ? ` + GST ${GST}% (${inr(gstAmount)})` : ""} = Total</td>
                  <td className="p-2 text-right">{inr(total)}</td><td />
                </tr>
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between rounded-md border px-3 py-2">
          <div>
            <p className="text-sm font-medium">GST {GST}%</p>
            <p className="text-muted-foreground text-xs">{gst ? `GST ${inr(gstAmount)} total mein add hoga` : "GST off"}</p>
          </div>
          <Switch checked={gst} onCheckedChange={setGst} />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label>Payment parts ({parts}) — pehla part 30%, baaki auto</Label>
            <Button type="button" size="sm" variant="outline" onClick={() => setStages((p) => [...p, ""])}>
              <Plus className="h-4 w-4" /> Add part
            </Button>
          </div>
          {stages.map((name, k) => (
            <div key={k} className="flex items-center gap-2">
              <span className="text-muted-foreground w-6 text-xs">{k + 1}.</span>
              <Input
                value={k === 0 ? FIRST_STAGE : name}
                readOnly={k === 0}
                required
                aria-invalid={k > 0 && !name.trim()}
                className={k > 0 && !name.trim() ? "border-destructive" : undefined}
                placeholder={`Part ${k + 1} ka naam (zaroori)`}
                onChange={(e) => setStages((p) => p.map((x, j) => (j === k ? e.target.value : x)))}
              />
              <span className="w-28 shrink-0 text-right text-sm">{inr(schedule[k]?.amount ?? 0)} <span className="text-muted-foreground text-xs">({pct(schedule[k]?.amount ?? 0)}%)</span></span>
              <button type="button" aria-label="Remove part" disabled={k === 0} className={k === 0 ? "invisible" : undefined} onClick={() => setStages((p) => p.filter((_, j) => j !== k))}>
                <Trash2 className="text-muted-foreground h-4 w-4" />
              </button>
            </div>
          ))}
        </div>

        {namesMissing && <p className="text-destructive text-xs">Har payment part ka naam bharna zaroori hai.</p>}
        <div>
          <Label>Notes (optional)</Label>
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        <DialogFooter className="gap-2">
          {(["draft", "submit"] as const).map((mode) => (
            <Button
              key={mode}
              variant={mode === "draft" ? "outline" : "default"}
              disabled={saving || items.length === 0 || namesMissing}
              onClick={() =>
                onSubmit({
                  items,
                  advanceAmount: schedule[0]?.amount ?? 0,
                  notes: notes.trim() || null,
                  paymentType: parts === 1 ? "total" : "parts",
                  partsCount: parts,
                  paymentSchedule: schedule,
                  gstEnabled: gst,
                  mode,
                })
              }
            >
              {saving ? "Saving…" : mode === "draft" ? "Save draft" : isHead ? "Approve & send to customer" : "Send to head for approval"}
            </Button>
          ))}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
