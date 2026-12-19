import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Download, MessageSquareText } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { hostingerPublicQuotation, type HostingerQuotationDocument } from '@/lib/crm/hostinger-public-quotation';
import { toNumber } from "@/lib/checked";
const inr = (v: number) => new Intl.NumberFormat('en-IN',{ style:'currency',currency:'INR',maximumFractionDigits:0 }).format(v);
export function HostingerPublicQuotation({ token }: { token: string }) {
 const qc = useQueryClient(), [feedback,setFeedback] = useState(false), [remark,setRemark] = useState('');
 const query = useQuery({ queryKey:['hostinger-public-quotation',token],queryFn:() => hostingerPublicQuotation<HostingerQuotationDocument>('document',{ token }),retry:false });
 const respond = useMutation({ mutationFn:(decision:'approve' | 'deny') => hostingerPublicQuotation<{ status:string }>('respond',{ token,decision,remark:remark.trim() || null }),onSuccess:({ status }) => { void qc.invalidateQueries({ queryKey:['hostinger-public-quotation',token] }); setFeedback(false); toast.success(status === 'approved' ? 'Thank you. Your quotation approval has been recorded.' : 'Your requested changes have been sent to your designer.'); },onError:(e:Error) => toast.error(e.message) });
 const doc = query.data, q = doc?.quotation;
 return <main className="min-h-screen bg-secondary px-4 py-8 sm:px-6"><div className="mx-auto max-w-4xl">
  {query.isLoading && <p role="status">Loading quotation…</p>}
  {query.error && <p role="alert" className="text-destructive">{query.error.message}</p>}
  {q && doc && <>
   <header className="flex flex-wrap items-start justify-between gap-5 border-b border-border pb-6"><img src="/logo.png" alt="Interior Home Expert" className="h-16 max-w-64 object-contain" /><div><h1 className="text-2xl font-semibold">Quotation</h1><p className="mt-2 break-all text-sm">{q.quote_number}{q.version > 1 ? ` · V${q.version}` : ''}</p><p className="mt-1 text-sm text-muted-foreground">{q.status === 'sent' ? 'Awaiting your decision' : q.status === 'approved' ? 'Approved' : q.status === 'denied' ? 'Changes requested' : 'Advance received'}</p></div></header>
   <div className="flex flex-wrap justify-between gap-6 py-6"><div><p className="text-sm text-muted-foreground">Billed to</p><h2 className="mt-1 text-lg font-semibold">{q.customer_name}</h2><p className="break-all text-sm">{q.customer_email}</p></div><div className="text-sm"><p className="font-semibold">{doc.billing.company_name || 'Interior Home Expert'}</p><p>{doc.billing.address}</p><p>{doc.billing.phone}</p>{q.gst_enabled && doc.billing.gstin && <p>GSTIN: {doc.billing.gstin}</p>}</div></div>
   <div className="flex justify-end"><Button variant="outline" asChild><a href={`/q/${token}/print`}><Download className="size-4" /> Print / Save as PDF</a></Button></div>
   <section className="mt-5 border-y border-border">{q.items.map((i,n) => <div key={n} className="flex justify-between gap-4 border-b border-border py-4 last:border-0"><div className="min-w-0"><h3 className="font-medium">{i.name}</h3>{i.description && <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{i.description}</p>}</div><span className="shrink-0">{inr(i.amount)}</span></div>)}</section>
   <div className="ml-auto mt-5 max-w-xs space-y-2 text-sm"><p className="flex justify-between"><span>Subtotal</span><span>{inr(toNumber(q.subtotal))}</span></p>{q.gst_enabled && <p className="flex justify-between"><span>GST (18%)</span><span>{inr(toNumber(q.gst_amount))}</span></p>}<p className="flex justify-between border-t border-border pt-3 text-lg font-semibold"><span>Total</span><span>{inr(q.total_amount)}</span></p></div>
   {doc.deliverables && doc.deliverables.length > 0 && <section className="mt-6"><h2 className="font-semibold">Deliverables</h2><ul className="mt-2 list-disc pl-5 text-sm">{doc.deliverables.map((v,n) => <li key={n}>{v}</li>)}</ul></section>}
   {(q.purpose || q.special_requirements || q.notes) && <section className="mt-6 space-y-2 whitespace-pre-wrap text-sm"><p>{q.purpose}</p><p>{q.special_requirements}</p><p>{q.notes}</p></section>}
   <section className="mt-6 border-t border-border pt-5"><h2 className="font-semibold">Payment terms</h2>{q.payment_schedule?.map((s,n) => <p key={n} className="mt-2 flex justify-between gap-4 text-sm"><span>{s.stage}</span><span>{inr(s.amount)}</span></p>)}</section>
   {doc.terms.length > 0 && <section className="mt-6"><h2 className="font-semibold">Terms &amp; conditions</h2><ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-muted-foreground">{doc.terms.map((v,n) => <li key={n}>{v}</li>)}</ol></section>}
   {q.status === 'sent' && <section className="mt-7 border-t border-border pt-5"><p className="mb-4 text-sm text-muted-foreground">Valid until {q.valid_until ? new Date(q.valid_until).toLocaleString('en-IN') : '—'}</p>{feedback ? <div className="space-y-3"><Textarea aria-label="Requested changes" placeholder="Tell us what needs to change" value={remark} onChange={(e) => setRemark(e.target.value)} /><div className="flex gap-2"><Button variant="outline" onClick={() => setFeedback(false)}>Cancel</Button><Button disabled={respond.isPending || !remark.trim()} onClick={() => respond.mutate('deny')}>Send feedback</Button></div></div> : <div className="flex flex-wrap gap-3"><Button variant="outline" onClick={() => setFeedback(true)}><MessageSquareText className="size-4" /> Request changes</Button><Button disabled={respond.isPending} onClick={() => respond.mutate('approve')}><Check className="size-4" /> Approve quotation</Button></div>}</section>}
   {q.status === 'approved' && <p role="status" className="mt-7 border-t border-border pt-5 text-sm">Your designer will contact you about the advance payment. Online payment submission is not available yet.</p>}
  </>}
 </div></main>;
}