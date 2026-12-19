import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { hostingerDatePermission, setHostingerProjectDates } from '@/lib/crm/adapter.hostinger';

export function HostingerProjectDates({ projectId, startDate, endDate }:{ projectId:string; startDate:string | null; endDate:string | null }) {
  const qc = useQueryClient();
  const perm = useQuery({ queryKey:['hostinger-date-permission', projectId], queryFn:() => hostingerDatePermission(projectId) });
  const [start, setStart] = useState(startDate ?? '');
  const [end, setEnd] = useState('');
  const isExec = perm.data?.isExecution ?? false;
  const save = useMutation({
    mutationFn:() => setHostingerProjectDates(projectId, end, isExec ? start : undefined),
    onSuccess:() => { toast.success('Dates saved and locked.'); for (const k of [['hostinger-project', projectId], ['hostinger-date-permission', projectId], ['hostinger-tasks', projectId], ['hostinger-projects']]) void qc.invalidateQueries({ queryKey:k }); },
    onError:(e:Error) => toast.error(e.message),
  });
  return <section className="mt-8"><h2 className="font-semibold">Dates</h2>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <div className="border-border rounded-lg border p-3"><p className="eyebrow">Start date{endDate || !isExec ? ' (locked)' : ''}</p><p className="numeral mt-1">{startDate ?? (isExec ? 'Not set' : 'Set with completion date')}</p></div>
      <div className="border-border rounded-lg border p-3"><p className="eyebrow">Planned completion{endDate ? ' (locked)' : ''}</p><p className="numeral mt-1">{endDate ?? 'Not set'}</p></div>
    </div>
    {perm.data?.allowed && <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); if (confirm('These dates will be locked after saving. Continue?')) save.mutate(); }}>
      {isExec && <Input aria-label="Start date" type="date" value={start} onChange={(e) => setStart(e.target.value)} />}
      <Input aria-label="Planned completion date" type="date" min={(isExec ? start : startDate) || undefined} value={end} onChange={(e) => setEnd(e.target.value)} />
      <Button type="submit" disabled={save.isPending || !end || (isExec && !start)}>Save and lock</Button>
    </form>}
    {endDate && <p className="text-muted-foreground mt-2 text-xs">Changing a locked date needs customer approval. Send a request below.</p>}
  </section>;
}
