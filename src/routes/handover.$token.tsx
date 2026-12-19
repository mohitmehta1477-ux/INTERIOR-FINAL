import { useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { isHostingerBackend } from '@/lib/crm/backend';
import { hostingerPublicHandover } from '@/lib/crm/hostinger-public-handover';
import { saveBase64File } from '@/lib/crm/adapter.hostinger';

export const Route = createFileRoute('/handover/$token')({
  head: () => ({ meta: [
    { title: 'Project handover — Interior Home Expert' },
    { name: 'description', content: 'Review your project documents and approve the handover.' },
    { property: 'og:title', content: 'Project handover — Interior Home Expert' },
    { property: 'og:description', content: 'Review your project documents and approve the handover.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary' },
    { name: 'robots', content: 'noindex' },
  ] }),
  component: HandoverPage,
});

type View = { kind:string; projectName:string; customerName:string | null; note:string | null; fileName:string; status:string; customerNote:string | null; decidedAt:string | null };

function HandoverPage() {
  const { token } = Route.useParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey:['public-handover', token], queryFn:() => hostingerPublicHandover<View>('read', { token }), enabled:isHostingerBackend, retry:false });
  const [note, setNote] = useState('');
  const decide = useMutation({
    mutationFn:(decision:'close' | 'execution' | 'reject') => hostingerPublicHandover('decide', { token, decision, ...(note.trim() ? { note:note.trim() } : {}) }),
    onSuccess:() => { toast.success('Thank you. Your decision has been recorded.'); void qc.invalidateQueries({ queryKey:['public-handover', token] }); },
    onError:(e:Error) => toast.error(e.message),
  });
  const download = () => { void hostingerPublicHandover<{ file:{ name:string; mime:string; data:string } }>('file', { token }).then((r) => saveBase64File(r.file)).catch((e:Error) => toast.error(e.message)); };
  const d = q.data;
  return <main className="mx-auto max-w-xl px-5 py-12">
    <p className="eyebrow">Interior Home Expert</p>
    <h1 className="text-display mt-2">Project handover</h1>
    {!isHostingerBackend && <p className="text-muted-foreground mt-6">Please open your handover from the customer portal.</p>}
    {q.isLoading && <p className="loading-state text-muted-foreground mt-6">Loading…</p>}
    {q.error && <p role="alert" className="text-destructive mt-6">{q.error.message}</p>}
    {d && <div className="mt-6 grid gap-4">
      <p>Dear {d.customerName ?? 'Customer'}, the complete documents for <b>{d.projectName}</b> are ready.</p>
      {d.note && <p className="bg-muted break-words rounded-md p-3 text-sm">{d.note}</p>}
      <Button variant="outline" onClick={download} className="justify-start"><Download className="size-4" /> {d.fileName}</Button>
      {d.status === 'pending' ? <>
        <Textarea aria-label="Your note" placeholder="Any note for the team (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="grid gap-2 sm:grid-cols-2">
          <Button disabled={decide.isPending} onClick={() => { if (confirm('Approve the handover and close this project?')) decide.mutate('close'); }}>Approve and close project</Button>
          {d.kind === 'execution_final' ? <Button variant="outline" disabled={decide.isPending || !note.trim()} onClick={() => decide.mutate('reject')}>Request changes</Button> : <Button variant="outline" disabled={decide.isPending} onClick={() => decide.mutate('execution')}>Approve and request execution quotation</Button>}
        </div>
      </> : <p className="border-border rounded-md border p-3 text-sm">{d.status === 'rejected' ? 'Your requested changes have been sent to the team. The project remains open.' : d.status === 'approved_closed' ? 'You approved the handover and the project is closed.' : 'You approved the handover and requested an execution quotation. Our team will contact you.'}</p>}
    </div>}
  </main>;
}
