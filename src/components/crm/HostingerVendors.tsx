import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { createHostingerVendor, hostingerVendorBids, listHostingerVendorOpportunities, listHostingerVendors, selectHostingerVendor, setHostingerVendorActive, submitHostingerVendorBid, type HostingerVendorOpportunity } from '@/lib/crm/adapter.hostinger';

const inr = (v:string | number) => '₹' + Number(v).toLocaleString('en-IN', { maximumFractionDigits:2 });

/** Super Admin: onboard pincode vendors and switch their access on or off. */
export function HostingerVendorAdmin() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey:['hostinger-vendors'], queryFn:listHostingerVendors });
  const empty = { name:'', email:'', phone:'', address:'', pincode:'', password:'' };
  const [f, setF] = useState(empty);
  const create = useMutation({ mutationFn:() => createHostingerVendor(f), onSuccess:() => { toast.success('Vendor account created.'); setF(empty); void qc.invalidateQueries({ queryKey:['hostinger-vendors'] }); }, onError:(e:Error) => toast.error(e.message) });
  const toggle = useMutation({ mutationFn:(v:{ id:string; active:boolean }) => setHostingerVendorActive(v.id, v.active), onSuccess:() => void qc.invalidateQueries({ queryKey:['hostinger-vendors'] }), onError:(e:Error) => toast.error(e.message) });
  const fields:[keyof typeof empty, string, string][] = [['name','Vendor name','text'],['email','Login email','email'],['phone','Phone','tel'],['pincode','Pincode','text'],['address','Address','text'],['password','Password (min 8)','password']];
  return <div className="mt-6 space-y-8">
    <form className="border-border bg-card grid gap-3 rounded-lg border p-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
      <h2 className="font-semibold sm:col-span-2">Add vendor</h2>
      {fields.map(([k, label, type]) => <label key={k} className="text-sm">{label}<Input className="mt-1" type={type} required value={f[k]} onChange={(e) => setF({ ...f, [k]:e.target.value })} /></label>)}
      <div className="sm:col-span-2"><Button type="submit" disabled={create.isPending}>{create.isPending ? 'Creating…' : 'Create vendor'}</Button></div>
    </form>
    <section><h2 className="font-semibold">Vendors</h2>
      {!q.data?.length ? <p className="text-muted-foreground mt-2 text-sm">{q.isPending ? 'Loading…' : 'No vendors yet.'}</p> :
      <ul className="mt-3 divide-y divide-border rounded-lg border border-border">{q.data.map((v) => <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
        <div><p className="font-medium">{v.name} <span className="text-muted-foreground">· {v.pincode}</span></p><p className="text-muted-foreground">{v.email} · {v.phone}</p></div>
        <Button size="sm" variant="outline" disabled={toggle.isPending} onClick={() => toggle.mutate({ id:v.id, active:!v.active })}>{v.active ? 'Deactivate' : 'Activate'}</Button>
      </li>)}</ul>}
    </section>
  </div>;
}

function Opportunity({ o }:{ o:HostingerVendorOpportunity }) {
  const qc = useQueryClient();
  const [rates, setRates] = useState<string[]>(o.items.map((_, i) => o.bid?.rates[i] ?? ''));
  const submit = useMutation({ mutationFn:() => submitHostingerVendorBid(o.projectId, rates), onSuccess:() => { toast.success('Rates submitted to Construction Head.'); void qc.invalidateQueries({ queryKey:['hostinger-vendor-opportunities'] }); }, onError:(e:Error) => toast.error(e.message) });
  const total = o.items.reduce((s, it, i) => s + (Number(rates[i]) || 0) * Number(it.quantity ?? 1), 0);
  return <article className="border-border bg-card rounded-lg border p-4">
    <div className="flex flex-wrap justify-between gap-2"><div><h2 className="font-semibold">{o.customerName}</h2><p className="text-muted-foreground text-sm">{o.projectName}</p></div><span className="text-muted-foreground text-sm">{o.pincode}</span></div>
    {o.selected && <p className="text-primary mt-2 text-sm font-medium">You are selected for this project.</p>}
    <form onSubmit={(e) => { e.preventDefault(); submit.mutate(); }}>
      {o.items.map((it, i) => <div key={it.index} className="border-border mt-3 grid gap-2 border-t pt-3 sm:grid-cols-[1fr_140px]">
        <div><p className="text-sm font-medium">{it.name}</p><p className="text-muted-foreground text-xs">{it.description}</p><p className="text-muted-foreground text-xs">{String(it.quantity)} {it.unit}</p></div>
        <Input aria-label={`Rate for ${it.name}`} type="number" min="0.01" step="0.01" required disabled={o.selected} value={rates[i] ?? ''} onChange={(e) => setRates(rates.map((r, j) => j === i ? e.target.value : r))} />
      </div>)}
      <div className="border-border mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3"><p className="text-sm">Your total <strong>{inr(total)}</strong></p>{!o.selected && <Button size="sm" type="submit" disabled={submit.isPending}>{o.bid ? 'Update rates' : 'Submit rates'}</Button>}</div>
    </form>
  </article>;
}
/** Vendor: rate-free pincode opportunities. */
export function HostingerVendorOpportunities() {
  const q = useQuery({ queryKey:['hostinger-vendor-opportunities'], queryFn:listHostingerVendorOpportunities });
  if (q.isPending) return <p className="loading-state text-muted-foreground mt-6 text-sm">Loading…</p>;
  if (!q.data?.length) return <p className="text-muted-foreground mt-6 text-sm">No execution work in your pincode right now.</p>;
  return <div className="mt-6 space-y-4">{q.data.map((o) => <Opportunity key={o.projectId} o={o} />)}</div>;
}
/** Execution project: Construction Head compares bids and fixes one vendor. */
export function HostingerVendorBids({ projectId }:{ projectId:string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey:['hostinger-vendor-bids', projectId], queryFn:() => hostingerVendorBids(projectId) });
  const pick = useMutation({ mutationFn:(vendorId:string) => selectHostingerVendor(projectId, vendorId), onSuccess:() => { toast.success('Vendor fixed and notified.'); void qc.invalidateQueries({ queryKey:['hostinger-vendor-bids', projectId] }); }, onError:(e:Error) => toast.error(e.message) });
  if (!q.data?.canView) return null;
  return <section className="mt-8"><h2 className="font-semibold">Vendor rates</h2>
    {!q.data.bids.length ? <p className="text-muted-foreground mt-2 text-sm">No vendor has submitted rates yet.</p> :
    <ul className="mt-3 divide-y divide-border rounded-lg border border-border">{q.data.bids.map((b) => <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
      <div><p className="font-medium">{b.name}{!b.active && ' (inactive)'}</p><p className="text-muted-foreground">{b.phone} · {new Date(b.submittedAt).toLocaleString('en-IN')}</p></div>
      <div className="flex items-center gap-3"><strong>{inr(b.total)}</strong>
        {q.data.selectedVendorId === b.vendorId ? <span className="text-primary font-medium">Selected</span> : q.data.canSelect && <Button size="sm" disabled={pick.isPending || !b.active} onClick={() => { if (confirm(`Fix ${b.name} for this project? This cannot be changed.`)) pick.mutate(b.vendorId); }}>Select</Button>}</div>
    </li>)}</ul>}
  </section>;
}
