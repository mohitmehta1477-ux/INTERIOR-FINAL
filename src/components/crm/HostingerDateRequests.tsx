import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { listHostingerDateRequests, requestHostingerDateChange } from '@/lib/crm/adapter.hostinger';

const label:Record<string, string> = { pending:'Waiting for customer', approved:'Approved', rejected:'Declined' };
const copy = (t:string) => { void navigator.clipboard.writeText(`${window.location.origin}/date-change/${t}`).then(() => toast.success('Customer link copied.')); };

/** Locked completion date: team asks the customer to approve a new date. */
export function HostingerDateRequests({ projectId }:{ projectId:string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey:['hostinger-date-requests', projectId], queryFn:() => listHostingerDateRequests(projectId) });
  const [date, setDate] = useState(''); const [reason, setReason] = useState('');
  const send = useMutation({
    mutationFn:() => requestHostingerDateChange(projectId, date, reason.trim()),
    onSuccess:() => { toast.success('Request emailed to the customer for approval.'); setDate(''); setReason(''); void qc.invalidateQueries({ queryKey:['hostinger-date-requests', projectId] }); },
    onError:(e:Error) => toast.error(e.message),
  });
  if (!q.data || (!q.data.canRequest && !q.data.requests.length)) return null;
  return <section className="mt-6"><h3 className="text-sm font-semibold">Completion date changes</h3>
    {q.data.canRequest && <form className="mt-2 grid gap-2" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
      <label className="text-sm">New completion date<Input className="mt-1" type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <Textarea aria-label="Reason" placeholder="Reason for the change (customer will see this)" required minLength={5} value={reason} onChange={(e) => setReason(e.target.value)} />
      <div><Button size="sm" type="submit" disabled={send.isPending || !date || reason.trim().length < 5}>Send to customer</Button></div>
    </form>}
    <ul className="mt-3 space-y-2">{q.data.requests.map((r) => <li key={r.id} className="border-border rounded-md border p-3 text-sm">
      <div className="flex flex-wrap justify-between gap-2"><span>{r.oldDate} → <b>{r.newDate}</b></span><span className="text-muted-foreground">{label[r.status] ?? r.status}</span></div>
      {r.reason && <p className="text-muted-foreground mt-1 break-words">{r.reason}</p>}
      {r.reviewToken && <Button className="mt-2" size="sm" variant="outline" onClick={() => copy(r.reviewToken!)}>Copy customer link</Button>}
    </li>)}</ul>
  </section>;
}
