import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { assignHostingerSiteEngineer, hostingerSiteEngineers } from '@/lib/crm/adapter.hostinger';

/** Shown only to the Construction Head of an execution project. */
export function HostingerSiteEngineer({ projectId }:{ projectId:string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey:['hostinger-site-engineers', projectId], queryFn:() => hostingerSiteEngineers(projectId) });
  const [pick, setPick] = useState('');
  const assign = useMutation({
    mutationFn:() => assignHostingerSiteEngineer(projectId, pick),
    onSuccess:() => { toast.success('Site Engineer assigned and notified.'); for (const k of [['hostinger-project', projectId], ['hostinger-projects'], ['hostinger-date-permission', projectId]]) void qc.invalidateQueries({ queryKey:k }); },
    onError:(e:Error) => toast.error(e.message),
  });
  if (!q.data?.canAssign) return null;
  return <section className="mt-8"><h2 className="font-semibold">Site Engineer</h2>
    {!q.data.engineers.length ? <p className="text-muted-foreground mt-2 text-sm">No active Site Engineer in the Construction department. Add one in Settings first.</p> :
    <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); assign.mutate(); }}>
      <select aria-label="Site Engineer" className="bg-card border-border h-10 rounded-md border px-2 text-sm" value={pick} onChange={(e) => setPick(e.target.value)}>
        <option value="">Choose Site Engineer</option>
        {q.data.engineers.map((e) => <option key={e.id} value={e.id}>{e.full_name ?? 'Site Engineer'}</option>)}
      </select>
      <Button type="submit" disabled={!pick || assign.isPending}>Assign</Button>
    </form>}
  </section>;
}
