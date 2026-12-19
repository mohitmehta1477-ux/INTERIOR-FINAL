import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, ShieldCheck, Send, Copy, CreditCard } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell, useCurrentUser } from './AppShell';
import { QuotationDialog, type QuotationFormValues, type ReviseSource } from './QuotationDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { db } from '@/lib/crm/db';
import { listHostingerQuotations, saveHostingerQuotation, requestHostingerQuotationReview, decideHostingerQuotationReview, sendHostingerQuotation, createHostingerPaymentLink, type HostingerQuotation } from '@/lib/crm/adapter.hostinger';
import type { Lead } from '@/lib/crm/types';
const inr = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);
export function HostingerQuotationDesk() {
 const me = useCurrentUser(), qc = useQueryClient();
 const quotations = useQuery({ queryKey: ['hostinger-quotations'], queryFn: listHostingerQuotations });
 const leads = useQuery({ queryKey: ['leads'], queryFn: () => db.listLeads() });
 const [search,setSearch] = useState(''), [picker,setPicker] = useState(false), [lead,setLead] = useState<Lead | null>(null), [source,setSource] = useState<ReviseSource | null>(null), [open,setOpen] = useState(false), [detail,setDetail] = useState<HostingerQuotation | null>(null);
 const refresh = () => void qc.invalidateQueries({ queryKey: ['hostinger-quotations'] });
 const payment = useMutation({ mutationFn:(id:string) => createHostingerPaymentLink(id),onSuccess:({ url }) => { setPaymentUrl(url); toast.success('Private payment link created.'); },onError:(e:Error) => toast.error(e.message) });
 const [paymentUrl,setPaymentUrl] = useState('');
 const send = useMutation({ mutationFn:sendHostingerQuotation,onSuccess:() => { refresh(); toast.success('Customer quotation email queued'); },onError:(e:Error) => toast.error(e.message) });
 const save = useMutation({ mutationFn: (values: QuotationFormValues) => { if (!lead) throw new Error('Select a lead.'); return saveHostingerQuotation(lead.id,values); }, onSuccess: () => { refresh(); setOpen(false); toast.success('Quotation draft saved'); }, onError: (e: Error) => toast.error(e.message) });
 const review = useMutation({ mutationFn: requestHostingerQuotationReview, onSuccess: ({ status }) => { refresh(); toast.success(status === 'pending' ? 'Quotation sent for internal approval' : 'Quotation checked and ready for the customer-delivery step'); }, onError: (e: Error) => toast.error(e.message) });
 const decide = useMutation({ mutationFn: ({ id,decision }: { id: string; decision: 'approve' | 'reject' }) => decideHostingerQuotationReview(id,decision), onSuccess: () => { refresh(); toast.success('Review decision saved'); }, onError: (e: Error) => toast.error(e.message) });
 const revise = (q: HostingerQuotation) => {
  const selected = leads.data?.find((l) => l.id === q.lead_id);
  if (!selected) { toast.error('The lead is not available for revision.'); return; }
  setLead(selected); setSource({ ...q }); setOpen(true);
 };
 const filtered = (quotations.data ?? []).filter((q) => `${q.customer_name} ${q.quote_number}`.toLowerCase().includes(search.toLowerCase()));
 const canReview = me.data?.roles.some((r) => ['super_admin','sales_head'].includes(r));
 return <AppShell>
  <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="eyebrow">Proposals</p><h1 className="text-display mt-2">Quotations</h1></div><Button onClick={() => setPicker(true)}><Plus className="size-4" /> New quotation</Button></div>
  <div className="relative mt-6 max-w-md"><Search className="text-muted-foreground absolute left-3 top-3 size-4" /><Input aria-label="Search quotations" className="pl-9" placeholder="Customer or quotation number" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
  {quotations.isLoading && <p className="loading-state text-muted-foreground mt-6">Loading quotations…</p>}
  {quotations.error && <p role="alert" className="text-destructive mt-6">{quotations.error.message}</p>}
  {!quotations.isLoading && !quotations.error && !filtered.length && <p className="text-muted-foreground mt-6">No quotations yet.</p>}
  <div className="mt-6 space-y-3">{filtered.map((q) => <article key={q.id} className="border-border rounded-lg border p-5">
   <div className="flex flex-wrap justify-between gap-4"><div className="min-w-0"><h2 className="text-section break-words">{q.customer_name}</h2><p className="text-muted-foreground mt-1 break-words text-sm">{q.quote_number}{q.version > 1 ? ` · V${q.version}` : ''}</p><p className="text-muted-foreground mt-2 text-sm">{q.status === 'draft' ? 'Internal draft' : q.status} · {q.review_status ?? 'Not submitted for review'}{q.gst_required ? ' · GST-off approval' : ''}{q.discount_required ? ' · Discount approval' : ''}</p></div><p className="numeral text-xl">{inr(q.total_amount)}</p></div>
   <div className="mt-4 flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={() => setDetail(q)}>View details</Button>{q.status !== 'paid' && !q.superseded_at && <Button variant="outline" size="sm" onClick={() => revise(q)}>Revise</Button>}{q.status === 'draft' && !q.superseded_at && !['pending','approved','ready'].includes(q.review_status ?? '') && <Button size="sm" disabled={review.isPending} onClick={() => review.mutate(q.id)}><ShieldCheck className="size-4" /> Submit for review</Button>}{q.review_status === 'pending' && canReview && <><Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ id:q.id,decision:'approve' })}>Approve</Button><Button variant="outline" size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ id:q.id,decision:'reject' })}>Reject</Button></>}{q.status === 'draft' && !q.superseded_at && ['ready','approved'].includes(q.review_status ?? '') && <Button size="sm" disabled={send.isPending} onClick={() => send.mutate(q.id)}><Send className="size-4" /> Send to customer</Button>}{q.status !== 'draft' && !q.superseded_at && q.public_token && <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard.writeText(`${window.location.origin}/q/${q.public_token}`).then(() => toast.success('Private customer link copied')).catch(() => toast.error('Could not copy the link.')); }}><Copy className="size-4" /> Copy customer link</Button>}</div>
  </article>)}</div>
  {(quotations.data ?? []).filter((q) => q.status === 'approved' && !q.superseded_at).map((q) => <div key={`payment-${q.id}`} className="mt-4 flex flex-wrap items-center gap-3"><span className="text-sm">{q.quote_number}</span><Button size="sm" disabled={payment.isPending} onClick={() => payment.mutate(q.id)}><CreditCard className="size-4" /> Request advance</Button></div>)}
  <Dialog open={Boolean(paymentUrl)} onOpenChange={(v) => !v && setPaymentUrl('')}><DialogContent><DialogHeader><DialogTitle>Customer payment link</DialogTitle></DialogHeader><Input aria-label="Customer payment link" readOnly value={paymentUrl} /><Button onClick={() => { void navigator.clipboard.writeText(paymentUrl).then(() => toast.success('Payment link copied.')).catch(() => toast.error('Could not copy the link.')); }}><Copy className="size-4" /> Copy link</Button><Button asChild variant="outline"><a href={paymentUrl} target="_blank" rel="noreferrer">Open payment page</a></Button></DialogContent></Dialog>
  <Dialog open={picker} onOpenChange={setPicker}><DialogContent><DialogHeader><DialogTitle>Select a lead</DialogTitle></DialogHeader>{leads.error && <p role="alert">{leads.error.message}</p>}<div className="max-h-96 space-y-2 overflow-y-auto">{(leads.data ?? []).filter((l) => !['lost','qualified','cancelled'].includes(l.status)).map((l) => <Button key={l.id} variant="outline" className="w-full justify-start" onClick={() => { setLead(l); setSource(null); setPicker(false); setOpen(true); }}>{l.name}</Button>)}</div></DialogContent></Dialog>
  <QuotationDialog open={open} onOpenChange={setOpen} lead={lead} revise={source} saving={save.isPending} onSubmit={(v) => save.mutate(v)} hiddenServices={['Construction','Renovation']} />
  <Dialog open={detail !== null} onOpenChange={(v) => !v && setDetail(null)}><DialogContent className="max-h-[85vh] overflow-y-auto"><DialogHeader><DialogTitle>{detail?.quote_number}</DialogTitle></DialogHeader><p className="flex justify-between gap-3 font-semibold"><span>Total</span><span>{inr(detail?.total_amount ?? 0)}</span></p>{detail?.items.map((i,n) => <div key={n} className="flex justify-between gap-3 text-sm"><span>{i.name}{i.description ? ` · ${i.description}` : ''}</span><span className="shrink-0">{inr(i.amount)}</span></div>)}<p className="text-sm">GST {detail?.gst_enabled ? 'included' : 'off'} · Advance {inr(detail?.advance_amount ?? 0)}</p>{Boolean(detail?.payment_schedule?.length) && <section className="border-t border-border pt-4"><h2 className="font-semibold">Payment milestones</h2>{detail?.payment_schedule?.map((stage, index) => <div key={index} className="mt-2 flex justify-between gap-3 text-sm"><span className="min-w-0 break-words">{stage.stage}</span><span className="shrink-0">{inr(stage.amount)}</span></div>)}</section>}{detail?.notes && <p className="whitespace-pre-wrap text-sm">{detail.notes}</p>}</DialogContent></Dialog>
 </AppShell>;
}
