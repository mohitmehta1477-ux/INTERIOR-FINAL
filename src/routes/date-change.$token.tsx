import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { isHostingerBackend } from '@/lib/crm/backend';
import { hostingerPublicDateRequest } from '@/lib/crm/hostinger-public-date-request';

export const Route = createFileRoute('/date-change/$token')({
  head: () => ({ meta: [
    { title: 'Completion date change — Interior Home Expert' },
    { name: 'description', content: 'Approve or decline a change to your project completion date.' },
    { property: 'og:title', content: 'Completion date change — Interior Home Expert' },
    { property: 'og:description', content: 'Approve or decline a change to your project completion date.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
    { name: 'robots', content: 'noindex' },
  ] }),
  component: DateChangePage,
});
type View = { projectName:string; customerName:string | null; oldDate:string | null; newDate:string; reason:string | null; status:string; decidedAt:string | null };
const done:Record<string, string> = { approved:'You approved the new completion date.', rejected:'You declined this date change. The original date stays.', expired:'This link has expired. Please ask the team to send a new request.' };

function DateChangePage() {
  const { token } = Route.useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey:['public-date-request', token], queryFn:() => hostingerPublicDateRequest<View>('read', { token }), enabled:isHostingerBackend, retry:false });
  const decide = useMutation({
    mutationFn:(approve:boolean) => hostingerPublicDateRequest('decide', { token, approve }),
    onSuccess:() => { toast.success('Thank you. Your decision has been recorded.'); void qc.invalidateQueries({ queryKey:['public-date-request', token] }); },
    onError:(e:Error) => toast.error(e.message),
  });
  const d = q.data;
  return <main className="mx-auto max-w-xl px-5 py-12">
    <p className="eyebrow">Interior Home Expert</p>
    <h1 className="text-display mt-2">Completion date change</h1>
    {!isHostingerBackend && <p className="text-muted-foreground mt-6">Please open this request from the customer portal.</p>}
    {q.isLoading && <p className="loading-state text-muted-foreground mt-6">Loading…</p>}
    {q.error && <p role="alert" className="text-destructive mt-6">{q.error.message}</p>}
    {d && <div className="mt-6 grid gap-4">
      <p>Dear {d.customerName ?? 'Customer'}, our team requests a new planned completion date for <b>{d.projectName}</b>.</p>
      <p className="border-border rounded-md border p-3">Current date: <b>{d.oldDate}</b><br />Requested date: <b>{d.newDate}</b></p>
      {d.reason && <p className="bg-muted break-words rounded-md p-3 text-sm">Reason: {d.reason}</p>}
      {d.status === 'pending' ? <div className="grid gap-2 sm:grid-cols-2">
        <Button disabled={decide.isPending} onClick={() => decide.mutate(true)}>Approve new date</Button>
        <Button variant="outline" disabled={decide.isPending} onClick={() => { if (confirm('Decline this date change?')) decide.mutate(false); }}>Decline</Button>
      </div> : <p className="border-border rounded-md border p-3 text-sm">{done[d.status] ?? 'This request has been decided.'}</p>}
    </div>}
  </main>;
}
