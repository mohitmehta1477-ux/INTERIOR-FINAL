import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, Receipt, RefreshCw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell, useCurrentUser } from './AppShell';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { db } from '@/lib/crm/db';
import { listHostingerPayments, deleteHostingerPayment, assignHostingerPayment, decideHostingerPayment, downloadHostingerPaymentProof, inviteHostingerProjectCustomer, type HostingerCustomerAccess, type HostingerPayment } from '@/lib/crm/adapter.hostinger';
import { FINANCE_ROLES } from '@/lib/crm/types';

function accessMessage(access?:HostingerCustomerAccess) {
 if (access?.invited) return 'Payment confirmed. Receipt and customer password-setup emails queued.';
 if (access?.ready) return 'Payment confirmed. Customer already has login access.';
 const reason = access?.reason === 'customer-email-required' ? 'customer email is missing or invalid' : access?.reason === 'customer-account-conflict' ? 'the customer email conflicts with another account' : 'customer access needs review';
 return `Payment confirmed, but login setup was not emailed: ${reason}.`;
}

export function HostingerFinanceDesk() {
 const me = useCurrentUser(), qc = useQueryClient(), roles = me.data?.roles ?? [];
 const finance = roles.some((r) => FINANCE_ROLES.includes(r)) || roles.includes('super_admin');
 const canOpen = finance || roles.includes('sales_head');
 const leader = roles.some((r) => ['super_admin','finance_head','finance_manager'].includes(r));
 const requests = useQuery({ queryKey:['hostinger-payments'],queryFn:listHostingerPayments,enabled:canOpen,refetchInterval:30000 });
 const team = useQuery({ queryKey:['team'],queryFn:() => db.listEmployees(),enabled:canOpen });
 const [notes,setNotes] = useState<Record<string,string>>({});
 const refresh = () => { void qc.invalidateQueries({ queryKey:['hostinger-payments'] }); void qc.invalidateQueries({ queryKey:['hostinger-quotations'] }); };
 const assign = useMutation({ mutationFn:({ id,to }:{ id:string;to:string | null }) => assignHostingerPayment(id,to),onSuccess:() => { refresh(); toast.success('Payment request assigned.'); },onError:(e:Error) => toast.error(e.message) });
 const decide = useMutation({ mutationFn:({ id,decision }:{ id:string;decision:'confirm' | 'reject' }) => decideHostingerPayment(id,decision,notes[id]?.trim() || null),onSuccess:(res) => { refresh(); if (res.status === 'confirmed') toast.success(accessMessage(res.customerAccess)); else toast.success('Payment rejected.'); },onError:(e:Error) => toast.error(e.message) });
 const invite = useMutation({ mutationFn:(input:{ projectId?:string; requestId?:string }) => inviteHostingerProjectCustomer(input),onSuccess:(res) => { if (res.invited) toast.success('Customer password-setup email queued.'); else if (res.ready) toast.success('Customer already has login access. They can use Forgot password on the sign-in page.'); else toast.error(accessMessage(res)); },onError:(e:Error) => toast.error(e.message) });
 const [deleting,setDeleting] = useState<HostingerPayment | null>(null);
 const remove = useMutation({ mutationFn:(id:string) => deleteHostingerPayment(id),onSuccess:() => { refresh(); void qc.invalidateQueries({ queryKey:['hostinger-projects'] }); setDeleting(null); toast.success('Payment deleted.'); },onError:(e:Error) => toast.error(e.message) });
 const superAdmin = me.data?.isSuperAdmin ?? false;
 const members = (team.data ?? []).filter((e) => e.roles.some((r) => FINANCE_ROLES.includes(r)));
 return <AppShell>
  <header className="flex flex-wrap items-end justify-between gap-4"><div><p className="eyebrow">Collections</p><h1 className="text-display mt-2">Finance desk</h1></div><Button variant="outline" size="icon" aria-label="Refresh payments" title="Refresh payments" onClick={refresh}><RefreshCw className="size-4" /></Button></header>
  {!canOpen && !me.isLoading && <p role="alert" className="text-muted-foreground mt-6">You do not have access to the Finance desk.</p>}
  {requests.isLoading && <p className="loading-state text-muted-foreground mt-6">Loading payments…</p>}
  {requests.error && <p role="alert" className="text-destructive mt-6">{requests.error.message}</p>}
  {canOpen && !requests.isLoading && !requests.error && !requests.data?.length && <p className="text-muted-foreground mt-6">No payment requests.</p>}
  <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{(requests.data ?? []).map((r) => {
   const pending = ['pending','assigned'].includes(r.status), holder = r.assigned_to === me.data?.id, canAct = finance && (leader || holder);
   const targets = leader ? members:members.filter((m) => m.manager_id === me.data?.id || m.id === me.data?.id);
   return <article key={r.id} className="border-border flex min-w-0 flex-col gap-3 rounded-lg border p-5">
    <div className="flex flex-wrap justify-between gap-2"><p className="eyebrow">{r.purpose === 'balance' ? 'Instalment':'Advance'} · {r.method}</p><span className="text-muted-foreground text-xs">{r.status}</span></div>
    <h2 className="break-words font-semibold">{r.customer_name}</h2><p className="numeral text-2xl">{new Intl.NumberFormat('en-IN',{ style:'currency',currency:'INR' }).format(Number(r.amount))}</p>
    <p className="text-muted-foreground break-words text-xs">{r.customer_email}</p><p className="text-muted-foreground text-xs">{r.submitted_at ? 'Payment details received':'Awaiting customer payment details'}</p>
    {r.customer_note && <p className="break-words text-sm">{r.customer_note}</p>}
    {r.has_proof && <Button size="sm" variant="outline" onClick={() => { void downloadHostingerPaymentProof(r.id).catch((e:Error) => toast.error(e.message)); }}><Download className="size-4" /> Payment proof</Button>}
    {pending && canAct && <><label className="text-muted-foreground text-xs">Assigned to<select aria-label={`Assign ${r.customer_name}`} className="bg-card border-border mt-1 h-10 w-full rounded-md border px-2 text-sm" value={r.assigned_to ?? ''} disabled={assign.isPending} onChange={(e) => assign.mutate({ id:r.id,to:e.target.value || null })}>{leader && <option value="">Unassigned</option>}{targets.map((m) => <option key={m.id} value={m.id}>{m.full_name || m.email}</option>)}</select></label><Textarea aria-label={`Finance notes for ${r.customer_name}`} placeholder="Reference or rejection reason" value={notes[r.id] ?? ''} onChange={(e) => setNotes((v) => ({ ...v,[r.id]:e.target.value }))} />{!r.submitted_at && <p className="bg-warning/15 text-warning-foreground rounded-md px-3 py-2 text-xs">Waiting for the customer to upload payment proof. Confirm and Reject unlock once they submit it from their payment link.</p>}<div className="mt-auto flex flex-wrap gap-2"><Button size="sm" disabled={decide.isPending || !r.submitted_at} onClick={() => decide.mutate({ id:r.id,decision:'confirm' })}>Confirm received</Button><Button size="sm" variant="destructive" disabled={decide.isPending || !r.submitted_at} onClick={() => decide.mutate({ id:r.id,decision:'reject' })}>Reject</Button></div></>}
    {r.notes && <p className="text-muted-foreground break-words text-sm">{r.notes}</p>}
    {r.status === 'confirmed' && <div className="mt-auto flex flex-wrap gap-2">{r.public_token && <Button asChild variant="outline" size="sm"><a href={`/receipt/${r.public_token}`} target="_blank" rel="noreferrer"><Receipt className="size-4" /> Receipt</a></Button>}{finance && <Button size="sm" disabled={invite.isPending} onClick={() => invite.mutate({ requestId:r.id,...(r.project_id ? { projectId:r.project_id }:{}) })}>{invite.isPending && invite.variables?.requestId === r.id ? 'Queueing…':'Send customer login'}</Button>}</div>}
    {superAdmin && <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive self-start" onClick={() => setDeleting(r)}><Trash2 className="size-4" /> Delete payment</Button>}
   </article>;
  })}</div>
  <Dialog open={deleting !== null} onOpenChange={(v) => { if (!v) setDeleting(null); }}><DialogContent>
   <DialogHeader><DialogTitle>Delete payment of {deleting?.customer_name}?</DialogTitle><DialogDescription>This payment with its proof, receipt and history will be removed for everyone. This cannot be undone.</DialogDescription></DialogHeader>
   <DialogFooter><Button variant="outline" onClick={() => setDeleting(null)}>Cancel</Button><Button variant="destructive" disabled={remove.isPending} onClick={() => { if (deleting) remove.mutate(deleting.id); }}>{remove.isPending ? 'Deleting…':'Delete payment'}</Button></DialogFooter>
  </DialogContent></Dialog>
 </AppShell>;
}