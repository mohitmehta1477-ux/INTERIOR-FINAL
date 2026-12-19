import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { downloadHostingerHandover, listHostingerHandovers, sendHostingerHandover } from '@/lib/crm/adapter.hostinger';

const STATUS:Record<string,string> = { pending:'Waiting for customer', approved_closed:'Approved — project closed', approved_execution:'Approved — execution quotation requested', rejected:'Customer requested changes' };
const CHECKS:Record<string,string> = { tasksComplete:'Tasks and completion documents', issuesClear:'Issues resolved', duesClear:'Dues cleared', headAssigned:'Construction Head and engineer assigned', dateSet:'Completion date set' };

const copy = (t:string) => { void navigator.clipboard.writeText(`${window.location.origin}/handover/${t}`).then(() => toast.success('Customer link copied.')); };

export function HostingerProjectHandover({ projectId }:{ projectId:string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey:['hostinger-handovers', projectId], queryFn:() => listHostingerHandovers(projectId) });
  const [note, setNote] = useState(''); const [file, setFile] = useState<File | null>(null);
  const send = useMutation({
    mutationFn:() => { if (!file) throw new Error('Attach the handover document.'); return sendHostingerHandover(projectId, file, note.trim() || undefined); },
    onSuccess:() => { setNote(''); setFile(null); toast.success('Handover sent. The customer has been emailed a private review link.'); void qc.invalidateQueries({ queryKey:['hostinger-handovers', projectId] }); },
    onError:(e:Error) => toast.error(e.message),
  });
  const d = q.data;
  return <section className="mt-8"><h2 className="font-semibold">Handover</h2>
    {q.error && <p role="alert" className="text-destructive mt-2 text-sm">{q.error.message}</p>}
    {d?.checks && <ul className="mt-2 grid gap-1 text-sm">{Object.entries(d.checks).map(([key, ok]) => <li key={key} className={ok ? 'text-muted-foreground' : 'text-destructive'}>{ok ? '✓' : '○'} {CHECKS[key] ?? key}</li>)}</ul>}
    {d?.canSend && <form className="mt-3 grid gap-2" onSubmit={(e) => { e.preventDefault(); if (file) send.mutate(); }}>
      <Textarea aria-label="Handover note" placeholder="Note for the customer (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="Handover document" type="file" accept="application/pdf,image/png,image/jpeg" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" />
        <Button type="submit" disabled={!file || send.isPending}>{send.isPending ? 'Sending…' : 'Send for customer approval'}</Button>
      </div>
      <p className="text-muted-foreground text-xs">Complete project document, JPG, PNG or PDF up to 10 MB.</p>
    </form>}
    {d && !d.handovers.length && !d.canSend && !d.isExecution && <p className="text-muted-foreground mt-2 text-sm">No handover yet.</p>}
    <ul className="mt-3 grid gap-2">{(d?.handovers ?? []).map((h) => <li key={h.id} className="border-border rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{STATUS[h.status] ?? h.status}</span><span className="text-muted-foreground text-xs">{new Date(h.createdAt).toLocaleDateString('en-IN')}</span></div>
      {h.note && <p className="mt-1 break-words">{h.note}</p>}
      {h.customerNote && <p className="text-muted-foreground mt-1 break-words">Customer: {h.customerNote}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => { void downloadHostingerHandover(h.id).catch((e:Error) => toast.error(e.message)); }}><Download className="size-4" /> {h.fileName}</Button>
        {h.reviewToken && <Button size="sm" variant="outline" onClick={() => { if (h.reviewToken) copy(h.reviewToken); }}><Copy className="size-4" /> Copy customer link</Button>}
      </div>
    </li>)}</ul>
  </section>;
}
