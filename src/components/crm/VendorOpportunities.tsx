import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, MapPin, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listVendorOpportunities, submitVendorBid } from "@/lib/vendors.functions";
import { vendorTotal, type VendorOpportunity } from "@/lib/crm/vendor";
import { toNumber } from "@/lib/checked";

const money = (n: number) => "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
function Opportunity({ opportunity: o }: { opportunity: VendorOpportunity }) {
  const qc = useQueryClient();
  const submit = useServerFn(submitVendorBid);
  const [values, setValues] = useState<string[]>(o.items.map((_, i) => o.bid?.rates[i]?.toString() ?? ""));
  const rates = values.map(Number);
  const mutation = useMutation({ mutationFn: () => submit({ data: { projectId: o.projectId, rates } }), onSuccess: () => {
    void qc.invalidateQueries({ queryKey: ["vendor-opportunities"] }); toast.success("Rates submitted to Construction Head.");
  }, onError: (e: Error) => toast.error(e.message) });
  return <article className="border-border bg-card rounded-lg border p-4 sm:p-5">
    <div className="flex flex-wrap justify-between gap-2"><div><h2 className="text-lg font-semibold">{o.customerName}</h2><p className="text-muted-foreground mt-1 text-sm">{o.projectName}</p></div><span className="text-muted-foreground flex items-center gap-1 text-sm"><MapPin className="size-4" />{o.pincode}</span></div>
    {o.selected && <p className="text-primary mt-3 flex items-center gap-2 text-sm font-medium"><CheckCircle2 className="size-4" />Selected for this project</p>}
    <form onSubmit={(e) => { e.preventDefault(); mutation.mutate(); }}>
      <div className="mt-4 space-y-3">{o.items.map((item, i) => <div key={item.index} className="border-border grid gap-3 border-t pt-3 sm:grid-cols-[1fr_130px_120px]"><div className="min-w-0"><p className="text-sm font-medium">{item.name}</p><p className="text-muted-foreground mt-1 break-words text-xs">{item.description}</p><p className="text-muted-foreground mt-1 text-xs">{item.quantity ?? 1} {item.unit}</p></div><div><label htmlFor={`${o.projectId}-${i}`} className="text-muted-foreground text-xs">Your rate (₹)</label><Input id={`${o.projectId}-${i}`} aria-label={`Rate for ${item.name}`} className="mt-1" type="number" min="0.01" max="100000000" step="0.01" required value={values[i] ?? ""} disabled={Boolean(o.selected)} onChange={(e) => setValues(values.map((v, index) => index === i ? e.target.value : v))} /></div><div className="text-sm sm:pt-6">{money(Math.round((rates[i] || 0) * toNumber(item.quantity ?? 1) * 100) / 100)}</div></div>)}</div>
      <div className="border-border mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-4"><p className="text-sm">Your bid total <strong className="ml-2">{money(vendorTotal(o.items, rates))}</strong></p>{!o.selected && <Button size="sm" type="submit" disabled={mutation.isPending || rates.some((r) => !Number.isFinite(r) || r <= 0) || !rates.length}><Send className="size-4" />{mutation.isPending ? "Submitting…" : o.bid ? "Update rates" : "Submit rates"}</Button>}</div>
      {o.bid && <p className="text-muted-foreground mt-3 text-xs">Submitted {new Date(o.bid.submitted_at).toLocaleString("en-IN")}</p>}
    </form>
  </article>;
}
export function VendorOpportunities() {
  const list = useServerFn(listVendorOpportunities);
  const query = useQuery({ queryKey: ["vendor-opportunities"], queryFn: () => list(), refetchInterval: 60000 });
  if (query.isPending) return <p className="loading-state text-muted-foreground mt-6 text-sm">Loading…</p>;
  if (query.error) return <p className="text-destructive mt-6 text-sm">{query.error.message}</p>;
  return <div className="mt-6 space-y-4">{query.data?.length ? query.data.map((o) => <Opportunity key={`${o.projectId}-${o.bid?.submitted_at ?? "new"}`} opportunity={o} />) : <p className="text-muted-foreground border-border border-t py-8 text-sm">No open quotations in your pincode.</p>}</div>;
}