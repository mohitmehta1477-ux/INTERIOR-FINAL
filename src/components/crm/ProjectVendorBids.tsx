import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Trophy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { listProjectVendorBids, selectProjectVendor } from "@/lib/vendors.functions";
import { listOf, toNumber } from "@/lib/checked";
const money = (n: number) => "₹" + toNumber(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
export function ProjectVendorBids({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  const list = useServerFn(listProjectVendorBids);
  const select = useServerFn(selectProjectVendor);
  const query = useQuery({ queryKey: ["project-vendor-bids", projectId], queryFn: () => list({ data: { projectId } }), refetchInterval: 60000 });
  const mutation = useMutation({ mutationFn: (vendorId: string) => select({ data: { projectId, vendorId } }), onSuccess: () => {
    void qc.invalidateQueries({ queryKey: ["project-vendor-bids", projectId] }); void qc.invalidateQueries({ queryKey: ["projects"] }); void qc.invalidateQueries({ queryKey: ["project-updates", projectId] }); toast.success("Vendor selected.");
  }, onError: (e: Error) => toast.error(e.message) });
  if (query.isPending) return <p className="loading-state text-muted-foreground mt-4 text-sm">Loading…</p>;
  if (query.error) return <p className="text-destructive mt-4 text-sm">{query.error.message}</p>;
  if (!query.data?.allowed) return <p className="text-muted-foreground mt-4 text-sm">Vendor comparisons are available to Construction Head and Super Admin only.</p>;
  const data = query.data;
  return <section className="mt-4"><h2 className="text-lg font-semibold">Vendor comparison</h2>{!data.bids.length && <p className="text-muted-foreground mt-4 text-sm">No vendor rates submitted yet.</p>}<div className="mt-4 grid items-start gap-4 lg:grid-cols-2">{data.bids.map((bid) => <article key={bid.id} className="border-border rounded-lg border p-4"><div className="flex flex-wrap justify-between gap-2"><div><h3 className="font-semibold">{bid.vendors?.name ?? "Vendor"}</h3><p className="text-muted-foreground mt-1 text-xs">{bid.vendors?.pincode} · {bid.vendors?.phone}</p></div><strong>{money(toNumber(bid.total))}</strong></div><p className="text-muted-foreground mt-2 text-xs">{bid.vendors?.address}</p><ul className="mt-3 space-y-2">{data.items.map((item, i) => <li key={item.index} className="border-border flex justify-between gap-3 border-t pt-2 text-xs"><span className="min-w-0 break-words">{item.name}<span className="text-muted-foreground block">{item.quantity ?? 1} {item.unit}</span></span><span className="shrink-0">{money(toNumber(listOf(bid.rates)[i] ?? 0))} / {item.unit || "unit"}</span></li>)}</ul><div className="mt-4">{data.selectedVendorId === bid.vendor_id ? <span className="text-primary flex items-center gap-1 text-sm font-semibold"><Trophy className="size-4" />Selected vendor</span> : !data.selectedVendorId && data.canSelect ? <Button size="sm" variant="outline" disabled={mutation.isPending} onClick={() => { if (window.confirm(`Fix ${bid.vendors?.name ?? "this vendor"} for this project? Other vendors will no longer see the quotation.`)) mutation.mutate(bid.vendor_id); }}><Check className="size-4" />Select vendor</Button> : null}</div></article>)}</div></section>;
}