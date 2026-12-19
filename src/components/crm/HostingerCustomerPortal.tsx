import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Download, LogOut, Phone, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { EscalationsPanel } from './EscalationsPanel';
import { VisitReports } from './VisitReports';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { LOGO_URL } from '@/lib/brand';
import { db } from '@/lib/crm/db';
import { listHostingerCustomerProjects, readHostingerCustomerProject, downloadHostingerCustomerDocument } from '@/lib/crm/adapter.hostinger';

const money = (s:string) => new Intl.NumberFormat('en-IN',{ style:'currency',currency:'INR',maximumFractionDigits:2 }).format(Number(s));
const label = (s:string) => s.replaceAll('_',' ');
export function HostingerCustomerPortal() {
  const [pick,setPick] = useState<string | null>(null);
  const navigate = useNavigate(), qc = useQueryClient();
  const projects = useQuery({ queryKey:['hostinger-customer-projects'],queryFn:listHostingerCustomerProjects,refetchInterval:60000 });
  const selected = projects.data?.find((p) => p.id === pick) ?? projects.data?.[0];
  const details = useQuery({ queryKey:['hostinger-customer-project',selected?.id],queryFn:() => selected ? readHostingerCustomerProject(selected.id) : Promise.reject(new Error('Select a project.')),enabled:Boolean(selected),refetchInterval:60000 });
  const d = details.data;
  async function download(id:string,kind:'task' | 'handover') {
    if (!selected) return;
    try { await downloadHostingerCustomerDocument(selected.id,id,kind); } catch(e) { toast.error(e instanceof Error ? e.message:'Download failed.'); }
  }
  async function signOut() { await db.signOut(); qc.clear(); await navigate({ to:'/',replace:true }); }
  return <div className="min-h-screen bg-background">
    <header className="border-b border-border px-4 py-4 sm:px-8"><div className="mx-auto flex max-w-5xl items-center justify-between gap-4"><img src={LOGO_URL} alt="Interior Home Expert" className="h-10 max-w-[180px] object-contain"/><Button variant="ghost" onClick={signOut}><LogOut className="size-4"/>Sign out</Button></div></header>
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-8">
      <div className="flex items-center justify-between gap-3"><h1 className="text-2xl font-semibold">My projects</h1><Button variant="outline" size="icon" aria-label="Refresh projects" onClick={() => { void projects.refetch(); void details.refetch(); }}><RefreshCw className="size-4"/></Button></div>
      {projects.isPending && <p className="loading-state text-muted-foreground">Loading projects…</p>}
      {projects.error && <p role="alert" className="text-destructive">{projects.error.message}</p>}
      {projects.data?.length === 0 && <p className="text-muted-foreground">No project is linked to your account yet.</p>}
      <nav aria-label="Your projects" className="flex flex-wrap gap-2">{projects.data?.map((p) => <Button key={p.id} variant={p.id === selected?.id ? 'default':'outline'} aria-pressed={p.id === selected?.id} className="h-auto min-h-10 max-w-full whitespace-normal text-left" onClick={() => setPick(p.id)}>{p.name} · {label(p.kind)}</Button>)}</nav>
      {details.isFetching && <p className="loading-state text-sm text-muted-foreground">Loading project…</p>}
      {details.error && <p role="alert" className="text-destructive">{details.error.message}</p>}
      {d && <>
        <section className="space-y-3 border-b border-border pb-6"><h2 className="break-words text-xl font-semibold">{d.project.name}</h2><p className="capitalize text-muted-foreground">{label(d.project.status)}</p><dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">{[['Start',d.project.startDate ?? 'Not set'],['Completion',d.project.endDate ?? 'Not set'],['Project total',money(d.project.total)],['Advance paid',money(d.project.advance)]].map(([k,v]) => <div key={k}><dt className="text-sm text-muted-foreground">{k}</dt><dd className="break-words font-medium">{v}</dd></div>)}</dl></section>
        <Tabs defaultValue="tasks" key={d.project.id}>
          <TabsList className="mb-5 flex h-auto flex-wrap justify-start gap-1"><TabsTrigger value="tasks">Progress</TabsTrigger><TabsTrigger value="team">My team</TabsTrigger><TabsTrigger value="payments">Payments</TabsTrigger><TabsTrigger value="quotations">Quotations</TabsTrigger><TabsTrigger value="handover">Handover</TabsTrigger><TabsTrigger value="visits">Site visits</TabsTrigger><TabsTrigger value="updates">Updates</TabsTrigger><TabsTrigger value="issues">Raise an issue</TabsTrigger></TabsList>
          <TabsContent value="tasks"><h3 className="mb-4 font-semibold">Project tasks</h3>{!d.tasks.length && <p className="text-muted-foreground">No tasks yet.</p>}{d.tasks.map((t) => <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-border py-4"><div className="min-w-0"><p className="break-words font-medium">{t.title}</p><p className="text-sm capitalize text-muted-foreground">{label(t.status)} · {t.dueDate ?? 'No due date'}</p></div>{t.fileName && <Button variant="outline" size="sm" onClick={() => download(t.id,'task')}><Download className="size-4"/>Document</Button>}</div>)}</TabsContent>
          <TabsContent value="team">{!d.team.length && <p className="text-muted-foreground">Team assignment is pending.</p>}{d.team.map((m) => <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-border py-4"><div className="min-w-0"><p className="break-words font-medium">{m.name ?? 'Team member'}</p><p className="mt-1 break-words text-sm text-muted-foreground">{m.designation ?? 'Designation not set'}</p></div>{m.phone && <a className="flex items-center gap-2 text-sm text-primary" href={`tel:${m.phone}`}><Phone className="size-4"/>{m.phone}</a>}</div>)}</TabsContent>
          <TabsContent value="payments">{!d.stages.length && <p className="text-muted-foreground">No remaining payment stages.</p>}{d.stages.map((s) => <div key={s.id} className="flex flex-wrap justify-between gap-3 border-b border-border py-4"><div><p className="font-medium">{s.name}</p><p className="text-sm capitalize text-muted-foreground">{label(s.status)} · {s.dueDate ?? 'Date pending'}</p></div><p>{money(s.amount)}</p></div>)}</TabsContent>
          <TabsContent value="quotations">{!d.quotations.length && <p className="text-muted-foreground">No delivered quotations.</p>}{d.quotations.map((q) => <div key={q.id} className="flex flex-wrap justify-between gap-3 border-b border-border py-4"><div><p className="font-medium">{q.number}</p><p className="text-sm capitalize text-muted-foreground">{q.purpose} · {label(q.status)}</p></div><p>{money(q.total)}</p></div>)}</TabsContent>
          <TabsContent value="handover">{!d.handovers.length && <p className="text-muted-foreground">No handover documents yet.</p>}{d.handovers.map((h) => <div key={h.id} className="space-y-2 border-b border-border py-4"><div className="flex flex-wrap items-center justify-between gap-3"><p className="font-medium">{h.kind === 'execution_final' ? 'Final execution handover':'Design handover'}</p>{h.available && <Button variant="outline" size="sm" onClick={() => download(h.id,'handover')}><Download className="size-4"/>Document</Button>}</div><p className="text-sm capitalize text-muted-foreground">{label(h.status)}</p>{h.note && <p className="whitespace-pre-wrap break-words text-sm">{h.note}</p>}{h.customerNote && <p className="whitespace-pre-wrap break-words text-sm">{h.customerNote}</p>}</div>)}</TabsContent>
          <TabsContent value="visits"><VisitReports projectId={d.project.id} canManage={false} /><p className="text-muted-foreground text-sm">Site visit reports from our team appear here.</p></TabsContent>
          <TabsContent value="issues"><EscalationsPanel projectId={d.project.id} mode="customer" /></TabsContent>
          <TabsContent value="updates">{!d.updates.length && <p className="text-muted-foreground">No updates yet.</p>}{d.updates.map((u) => <div key={u.id} className="space-y-2 border-b border-border py-4"><p className="font-medium">{u.title}</p><p className="whitespace-pre-wrap break-words text-sm">{u.body}</p><p className="text-xs text-muted-foreground">{new Date(u.createdAt).toLocaleDateString('en-IN')}</p></div>)}</TabsContent>
        </Tabs>
      </>}
    </main>
  </div>;
}