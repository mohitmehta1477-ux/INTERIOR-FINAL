import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { ChevronRight, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell, useCurrentUser } from './AppShell';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { HostingerProjectTasks } from './HostingerProjectTasks';
import { HostingerProjectDates } from './HostingerProjectDates';
import { HostingerDateRequests } from './HostingerDateRequests';
import { HostingerProjectHandover } from './HostingerProjectHandover';
import { HostingerSiteEngineer } from './HostingerSiteEngineer';
import { HostingerVendorBids } from './HostingerVendors';
import { EscalationsPanel } from './EscalationsPanel';
import { VisitReports } from './VisitReports';
import { deleteHostingerProject, listHostingerProjects, readHostingerProject, type HostingerProject } from '@/lib/crm/adapter.hostinger';

const inr = (v?:string) => v === undefined ? null : new Intl.NumberFormat('en-IN',{ style:'currency',currency:'INR',maximumFractionDigits:0 }).format(Number(v));
const label = (s:string) => s.replace(/_/g,' ');

function Badge({ p }:{ p:HostingerProject }) {
  return <span className="text-muted-foreground border-border rounded-full border px-2 py-0.5 text-xs capitalize">{p.kind} · {label(p.status)}</span>;
}

export function HostingerProjectDesk() {
  const q = useQuery({ queryKey:['hostinger-projects'],queryFn:listHostingerProjects });
  const list = q.data?.projects ?? [];
  return <AppShell>
    <header><p className="eyebrow">Delivery</p><h1 className="text-display mt-2">Projects</h1></header>
    {q.isLoading && <p className="loading-state text-muted-foreground mt-6">Loading projects…</p>}
    {q.error && <p role="alert" className="text-destructive mt-6">{q.error.message}</p>}
    {!q.isLoading && !q.error && !list.length && <p className="text-muted-foreground mt-6">No projects yet. Projects appear here once Finance confirms an advance payment.</p>}
    <ul className="mt-6 grid gap-3">{list.map((p) => <li key={p.id}>
      <Link to="/projects/$projectId" params={{ projectId:p.id }} className="border-border hover:bg-muted/40 flex min-w-0 items-center gap-4 rounded-lg border p-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><h2 className="break-words font-semibold">{p.name}</h2><Badge p={p} /></div>
          <p className="text-muted-foreground mt-1 text-sm">{p.department_name ?? 'No department'} · {p.owner_name ?? (p.awaiting_construction_head ? 'Waiting for Construction Head' : 'Unassigned')}</p>
          <p className="text-muted-foreground mt-1 text-xs">{p.paid_stages} paid · {p.pending_stages} pending payment stages</p>
        </div>
        {q.data?.canSeeMoney && <p className="numeral hidden text-lg sm:block">{inr(p.total_amount)}</p>}
        <ChevronRight className="text-muted-foreground size-4 shrink-0" />
      </Link></li>)}</ul>
  </AppShell>;
}

/** Shown to Super Admin only; the server refuses the delete for everyone else. */
function DeleteProject({ project }:{ project:HostingerProject }) {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const remove = useMutation({
    mutationFn: () => deleteHostingerProject(project.id),
    onSuccess: async () => {
      toast.success('Project deleted');
      setOpen(false);
      await qc.invalidateQueries({ queryKey:['hostinger-projects'] });
      qc.removeQueries({ queryKey:['hostinger-project',project.id] });
      await navigate({ to:'/projects' });
    },
    onError: (e:Error) => toast.error(e.message),
  });
  return <>
    <Button variant="destructive" size="sm" className="mt-4" onClick={() => setOpen(true)}><Trash2 className="size-4" /> Delete project</Button>
    <Dialog open={open} onOpenChange={setOpen}><DialogContent>
      <DialogHeader><DialogTitle>Delete {project.name}?</DialogTitle>
        <DialogDescription>The project, its tasks, dates, handover, site visits, customer issues, team list and all its payment records will be removed for everyone. This cannot be undone.</DialogDescription></DialogHeader>
      <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>{remove.isPending ? 'Deleting…' : 'Delete project'}</Button></DialogFooter>
    </DialogContent></Dialog>
  </>;
}

export function HostingerProjectDetail({ projectId }:{ projectId:string }) {
  const q = useQuery({ queryKey:['hostinger-project',projectId],queryFn:() => readHostingerProject(projectId) });
  const me = useCurrentUser();
  const d = q.data;
  return <AppShell>
    <Link to="/projects" className="text-muted-foreground text-sm">← All projects</Link>
    {q.isLoading && <p className="loading-state text-muted-foreground mt-6">Loading project…</p>}
    {q.error && <p role="alert" className="text-destructive mt-6">{q.error.message}</p>}
    {d && <>
      <header className="mt-4"><p className="eyebrow">{d.project.kind === 'execution' ? 'Execution project' : 'Design project'}</p><h1 className="text-display mt-2 break-words">{d.project.name}</h1>
        <div className="mt-2 flex flex-wrap gap-2"><Badge p={d.project} /></div>
        <p className="text-muted-foreground mt-2 text-sm">{d.project.department_name ?? 'No department'} · {d.project.owner_name ?? 'Unassigned'}{d.project.start_date ? ` · ${d.project.start_date} → ${d.project.end_date ?? '—'}` : ''}</p>
        {d.canSeeMoney && <p className="numeral mt-3 text-2xl">{inr(d.project.total_amount)} <span className="text-muted-foreground text-sm">· advance {inr(d.project.advance_paid)}</span></p>}
        {me.data?.isSuperAdmin && <DeleteProject project={d.project} />}
      </header>
      <section className="mt-8"><h2 className="font-semibold">Payment stages</h2>
        {!d.stages.length && <p className="text-muted-foreground mt-2 text-sm">No remaining payment stages.</p>}
        <ul className="divide-border mt-3 divide-y rounded-lg border">{d.stages.map((s) => <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
          <span className="break-words">{s.stage}</span>
          <span className="flex items-center gap-3">{d.canSeeMoney && <span className="numeral">{inr(s.amount)}</span>}<span className="text-muted-foreground capitalize">{label(s.status)}</span></span>
        </li>)}</ul>
      </section>
      {d.project.kind === 'execution' && <HostingerSiteEngineer projectId={projectId} />}
      {d.project.kind === 'execution' && <HostingerVendorBids projectId={projectId} />}
      <HostingerProjectDates key={`${d.project.start_date}-${d.project.end_date}`} projectId={projectId} startDate={d.project.start_date} endDate={d.project.end_date} />
      <HostingerDateRequests projectId={projectId} />
      <HostingerProjectTasks projectId={projectId} />
      <HostingerProjectHandover projectId={projectId} />
      <section className="mt-8"><h2 className="font-semibold">Site visits</h2><VisitReports projectId={projectId} canManage /></section>
      <section className="mt-8"><h2 className="mb-3 font-semibold">Customer issues</h2><EscalationsPanel projectId={projectId} mode="team" /></section>
      <section className="mt-8"><h2 className="font-semibold">Team</h2>
        {!d.members.length && <p className="text-muted-foreground mt-2 text-sm">No team members added yet.</p>}
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">{d.members.map((m) => <li key={m.id} className="border-border rounded-lg border p-3 text-sm"><p className="font-medium">{m.full_name ?? 'Team member'}</p><p className="text-muted-foreground">{m.role_note ?? ''}{m.phone ? ` · ${m.phone}` : ''}</p></li>)}</ul>
      </section>
      {d.linked.length > 0 && <section className="mt-8"><h2 className="font-semibold">Linked projects</h2>
        <ul className="mt-3 grid gap-2">{d.linked.map((p) => <li key={p.id}><Link to="/projects/$projectId" params={{ projectId:p.id }} className="border-border hover:bg-muted/40 flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">{p.name} <Badge p={p} /></Link></li>)}</ul>
      </section>}
    </>}
  </AppShell>;
}
