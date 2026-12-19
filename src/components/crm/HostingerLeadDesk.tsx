import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, CalendarClock, Trash2, Phone, Mail, MapPin, UserRound, Clock } from 'lucide-react';
import { toast } from 'sonner';
import { AppShell, useCurrentUser } from './AppShell';
import { LeadDialog } from './LeadDialog';
import { ActivityDialog } from './ActivityDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { db } from '@/lib/crm/db';
import { logHostingerFollowUp, hostingerEmailStatus, downloadHostingerLeadFile } from '@/lib/crm/adapter.hostinger';
import { staleLevel, staleLabel } from '@/lib/crm/staleness';
import { isClosed, statusLabel, type Lead, type LeadInput, type ActivityInput } from '@/lib/crm/types';

const STATUS_TONE: Record<string, string> = {
  new: 'bg-primary/10 text-primary',
  follow_up: 'bg-warning/15 text-warning-foreground',
  interested: 'bg-accent/15 text-accent',
  qualified: 'bg-success/15 text-success',
  lost: 'bg-destructive/10 text-destructive',
};
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';

export function HostingerLeadDesk() {
  const me = useCurrentUser();
  const qc = useQueryClient();
  const leads = useQuery({ queryKey: ['leads'], queryFn: () => db.listLeads() });
  const team = useQuery({ queryKey: ['team'], queryFn: () => db.listEmployees() });
  const activities = useQuery({ queryKey: ['activities'], queryFn: () => db.listActivities() });
  const emailStatus = useQuery({ queryKey: ['hostinger-email-status'], queryFn: hostingerEmailStatus });
  const [search, setSearch] = useState('');
  const [stage, setStage] = useState('open');
  const [editing, setEditing] = useState<Lead | null>(null);
  const [open, setOpen] = useState(false);
  const [activity, setActivity] = useState<Lead | null>(null);
  const [timeline, setTimeline] = useState<string | null>(null);
  const [closing, setClosing] = useState<Lead | null>(null);
  const [reason, setReason] = useState('');
  const audit = useQuery({ queryKey: ['audit', timeline], queryFn: () => db.listAudit(200, timeline ?? undefined), enabled: timeline !== null });
  const refresh = () => { for (const key of ['leads', 'activities', 'audit']) void qc.invalidateQueries({ queryKey: [key] }); };
  const save = useMutation({ mutationFn: (input: LeadInput) => editing ? db.updateLead(editing.id, input) : db.createLead(input), onSuccess: () => { refresh(); setOpen(false); toast.success(editing ? 'Lead updated' : 'Lead added'); }, onError: (e: Error) => toast.error(e.message) });
  const log = useMutation({ mutationFn: ({ input, date }: { input: ActivityInput; date: string | null }) => logHostingerFollowUp(input, date), onSuccess: () => { refresh(); setActivity(null); toast.success('Activity and follow-up saved'); }, onError: (e: Error) => toast.error(e.message) });
  const close = useMutation({ mutationFn: async () => {
    if (!closing || !reason.trim()) throw new Error('An internal reason is required.');
    return db.updateLead(closing.id, { status: 'lost', notes: [closing.notes, `Marked dead — reason: ${reason.trim()}`].filter(Boolean).join('\n\n') });
  }, onSuccess: () => { refresh(); setClosing(null); setReason(''); toast.success('Lead marked dead'); }, onError: (e: Error) => toast.error(e.message) });
  const reopen = useMutation({ mutationFn: (id: string) => db.updateLead(id, { status: 'follow_up' }), onSuccess: () => { refresh(); toast.success('Lead reopened'); }, onError: (e: Error) => toast.error(e.message) });
  const remove = useMutation({ mutationFn: (id: string) => db.deleteLead(id), onSuccess: () => { refresh(); toast.success('Lead deleted'); }, onError: (e: Error) => toast.error(e.message) });
  const [deleting, setDeleting] = useState<Lead | null>(null);
  const isAdmin = me.data?.isSuperAdmin ?? false;
  const canAssign = isAdmin || (me.data?.roles.includes('sales_head') ?? false);
  const eligible = (team.data ?? []).filter((p) => p.is_active && p.roles.some((r) => r === 'sales_executive' || r === 'sales_head'));
  const visible = (leads.data ?? []).filter((l) => (stage === 'all' || (stage === 'open' ? !isClosed(l.status) : l.status === stage)) && [l.name, l.phone, l.email, l.city].some((v) => (v ?? '').toLowerCase().includes(search.toLowerCase())));
  const nameOf = (id: string) => team.data?.find((p) => p.id === id)?.full_name ?? 'Assigned employee';
  return <AppShell>
    <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="eyebrow">Pipeline</p><h1 className="text-display mt-2">Lead desk</h1><p className="text-muted-foreground mt-2 text-sm">{(leads.data ?? []).filter((l) => !isClosed(l.status)).length} open enquiries</p></div><Button onClick={() => { setEditing(null); setOpen(true); }}><Plus className="size-4" /> New lead</Button></div>
    <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">{([['follow_up','Follow-up'],['interested','Interested'],['qualified','Qualified'],['lost','Dead']] as const).map(([v, label]) => { const n = (leads.data ?? []).filter((l) => l.status === v).length; return <button key={v} type="button" onClick={() => setStage(stage === v ? 'open' : v)} className={`rounded-xl border p-4 text-left transition-colors ${stage === v ? 'border-primary bg-primary/5' : 'border-border bg-card hover:bg-muted/50'}`}><p className="text-muted-foreground text-xs font-medium uppercase tracking-wide">{label}</p><p className="mt-1 text-2xl font-semibold">{n}</p></button>; })}</div>
    <div className="mt-6 flex flex-wrap gap-3"><div className="relative min-w-0 flex-1"><Search className="text-muted-foreground absolute left-3 top-3 size-4" /><Input aria-label="Search leads" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search enquiries" /></div><select aria-label="Lead stage" className="border-border bg-background rounded-md border px-3 text-sm" value={stage} onChange={(e) => setStage(e.target.value)}>{[['open','Open'],['all','All'],['follow_up','Follow-up'],['interested','Interested'],['qualified','Qualified'],['lost','Dead']].map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></div>
    {leads.isLoading && <p className="loading-state text-muted-foreground mt-6">Loading leads…</p>}
    {leads.error && <p role="alert" className="text-destructive mt-6">{leads.error.message}</p>}
    {!leads.isLoading && !leads.error && visible.length === 0 && <p className="text-muted-foreground mt-8">No matching enquiries.</p>}
    <div className="mt-6 space-y-3">{visible.map((l) => { const idle = staleLevel({ lead: l, closed: isClosed(l.status), lastActivityAt: (activities.data ?? []).filter((a) => a.lead_id === l.id).map((a) => a.completed_at).toSorted().at(-1) ?? null }); return <article key={l.id} className={`border-border bg-card rounded-xl border p-4 shadow-sm transition-shadow hover:shadow-md sm:p-5 ${idle.level === 'late' ? 'ring-destructive/50 bg-destructive/5 ring-2' : ''}`}>
      {idle.level !== 'ok' && <p className={idle.level === 'late' ? 'text-destructive mb-2 text-sm' : 'text-muted-foreground mb-2 text-sm'}>{staleLabel(idle.level, idle.days)}</p>}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"><div className="flex min-w-0 gap-4"><div className="bg-primary/10 text-primary flex size-12 shrink-0 items-center justify-center rounded-full text-base font-semibold">{initials(l.name)}</div><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="break-words text-lg font-semibold">{l.name}</h2><span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_TONE[l.status] ?? 'bg-muted text-muted-foreground'}`}>{statusLabel(l.status)}</span></div><div className="text-muted-foreground mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm">{l.phone && <a href={`tel:${l.phone}`} className="hover:text-foreground inline-flex items-center gap-1.5"><Phone className="size-3.5" />{l.phone}</a>}{l.email && <a href={`mailto:${l.email}`} className="hover:text-foreground inline-flex min-w-0 items-center gap-1.5"><Mail className="size-3.5 shrink-0" /><span className="truncate">{l.email}</span></a>}{l.city && <span className="inline-flex items-center gap-1.5"><MapPin className="size-3.5" />{l.city}</span>}</div><div className="text-muted-foreground mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs"><span className="inline-flex items-center gap-1"><UserRound className="size-3" />{nameOf(l.assigned_to)}</span>{l.next_follow_up && <span className="inline-flex items-center gap-1"><Clock className="size-3" />Follow-up: {l.next_follow_up}</span>}</div></div></div><div className="flex flex-wrap items-center gap-2 lg:justify-end">
        {!isClosed(l.status) && <><Button size="sm" variant="outline" onClick={() => { setEditing(l); setOpen(true); }}>Edit</Button><Button size="sm" onClick={() => setActivity(l)}><CalendarClock className="size-4" /> Log activity</Button><Button size="sm" variant="outline" onClick={() => { setClosing(l); setReason(''); }}>Mark dead</Button></>}
        {!isClosed(l.status) && <Button asChild size="sm" variant="outline"><Link to="/quotations">Quotations</Link></Button>}
        {isAdmin && l.status === 'lost' && <Button size="sm" variant="outline" disabled={reopen.isPending} onClick={() => reopen.mutate(l.id)}>Reopen</Button>}
        <Button size="sm" variant="ghost" onClick={() => setTimeline(timeline === l.id ? null : l.id)}>Timeline</Button>
        {isAdmin && <Button size="icon" variant="ghost" aria-label={`Delete ${l.name}`} onClick={() => setDeleting(l)}><Trash2 className="size-4" /></Button>}
      </div></div>
      {timeline === l.id && <div className="border-border mt-4 space-y-3 border-t pt-4">{l.notes && <p className="whitespace-pre-wrap text-sm">{l.notes}</p>}{(activities.data ?? []).filter((a) => a.lead_id === l.id).map((a) => <div key={a.id}><p className="text-sm font-medium">{a.activity_type === 'meeting' ? 'Google Meet' : a.activity_type} · {a.outcome}</p><p className="whitespace-pre-wrap text-sm">{a.notes}</p><p className="text-muted-foreground text-xs">{new Date(a.completed_at).toLocaleString('en-IN')} · {nameOf(a.user_id)}</p></div>)}{audit.data?.map((a) => <p key={a.id} className="text-muted-foreground text-xs">{a.action}{a.field_name ? ` · ${a.field_name}: ${a.new_value ?? 'cleared'}` : ''} · {new Date(a.created_at).toLocaleString('en-IN')}</p>)}{audit.error && <p role="alert" className="text-destructive text-sm">{audit.error.message}</p>}</div>}
      {l.layout_url && <Button variant="outline" size="sm" onClick={() => void downloadHostingerLeadFile(l.layout_url ?? '').catch((e: Error) => toast.error(e.message))}>Floor plan</Button>}
      {l.picture_url && <Button variant="outline" size="sm" onClick={() => void downloadHostingerLeadFile(l.picture_url ?? '').catch((e: Error) => toast.error(e.message))}>Site picture</Button>}
    </article>; })}</div>
    <LeadDialog open={open} onOpenChange={setOpen} lead={editing} saving={save.isPending} onSubmit={(v) => save.mutate(v)} team={eligible} canAssign={canAssign} currentUserId={me.data?.id ?? ''} />
    <ActivityDialog open={activity !== null} onOpenChange={(v) => !v && setActivity(null)} leadId={activity?.id ?? null} leadName={activity?.name ?? ''} leadEmail={activity?.email ?? null} emailAvailable={emailStatus.data?.configured ?? false} emailQueued saving={log.isPending} currentFollowUp={activity?.next_follow_up ?? null} onSubmit={(input, date) => log.mutate({ input, date })} />
    <Dialog open={closing !== null} onOpenChange={(v) => !v && setClosing(null)}><DialogContent><DialogHeader><DialogTitle>Mark {closing?.name} as dead?</DialogTitle></DialogHeader><Textarea aria-label="Internal closure reason" placeholder="Internal reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} /><DialogFooter><Button variant="outline" onClick={() => setClosing(null)}>Cancel</Button><Button variant="destructive" disabled={!reason.trim() || close.isPending} onClick={() => close.mutate()}>Mark dead</Button></DialogFooter></DialogContent></Dialog>
    <Dialog open={deleting !== null} onOpenChange={(v) => !v && setDeleting(null)}><DialogContent><DialogHeader><DialogTitle>Delete {deleting?.name}?</DialogTitle></DialogHeader><DialogFooter><Button variant="outline" onClick={() => setDeleting(null)}>Cancel</Button><Button variant="destructive" disabled={remove.isPending} onClick={() => { if (deleting) remove.mutate(deleting.id, { onSuccess: () => setDeleting(null) }); }}>Delete lead</Button></DialogFooter></DialogContent></Dialog>
  </AppShell>;
}