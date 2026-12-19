import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { addHostingerTaskLog, completeHostingerTask, createHostingerTask, downloadHostingerTaskFile, listHostingerTasks, setHostingerTaskStatus, type HostingerTask } from '@/lib/crm/adapter.hostinger';

const today = () => new Date().toISOString().slice(0, 10);

const onErr = (e:Error) => toast.error(e.message);

function TaskRow({ t, canManage, refresh }:{ t:HostingerTask; canManage:boolean; refresh:() => void }) {
  const [note, setNote] = useState('');
  const status = useMutation({ mutationFn:(s:'todo' | 'in_progress') => setHostingerTaskStatus(t.id, s), onSuccess:refresh, onError:onErr });
  const log = useMutation({ mutationFn:() => addHostingerTaskLog(t.id, today(), note.trim()), onSuccess:() => { setNote(''); refresh(); toast.success('Work note added.'); }, onError:onErr });
  const done = useMutation({ mutationFn:(f:File) => completeHostingerTask(t.id, f), onSuccess:() => { refresh(); toast.success('Task marked as completed.'); }, onError:onErr });
  const isDone = t.status === 'done';
  return <li className="border-border rounded-lg border p-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0"><p className="break-words font-medium">{t.title}</p><p className="text-muted-foreground text-xs">{t.startDate ?? '—'} → {t.dueDate ?? '—'}</p></div>
      <span className="text-muted-foreground text-xs capitalize">{t.status.replace('_', ' ')}</span>
    </div>
    {t.fileName && <Button size="sm" variant="outline" className="mt-3" onClick={() => { void downloadHostingerTaskFile(t.id).catch(onErr); }}><Download className="size-4" /> {t.fileName}</Button>}
    {canManage && !isDone && <div className="mt-3 flex flex-wrap gap-2">
      <Button size="sm" variant="outline" disabled={status.isPending} onClick={() => status.mutate(t.status === 'in_progress' ? 'todo' : 'in_progress')}>{t.status === 'in_progress' ? 'Move back to to-do' : 'Start task'}</Button>
      <label className="border-border hover:bg-muted/40 inline-flex h-9 cursor-pointer items-center rounded-md border px-3 text-sm">
        {done.isPending ? 'Uploading…' : 'Complete with file'}
        <input type="file" accept="application/pdf,image/png,image/jpeg" className="sr-only" disabled={done.isPending} onChange={(e) => { const f = e.target.files?.[0]; if (f) done.mutate(f); e.target.value = ''; }} />
      </label>
    </div>}
    {canManage && <div className="mt-3 flex flex-col gap-2 sm:flex-row"><Textarea aria-label={`Work note for ${t.title}`} placeholder="Today's work note" value={note} onChange={(e) => setNote(e.target.value)} className="min-h-10" /><Button size="sm" disabled={log.isPending || note.trim().length < 2} onClick={() => log.mutate()}>Add note</Button></div>}
    {t.logs.length > 0 && <ul className="text-muted-foreground mt-3 space-y-1 text-sm">{t.logs.map((l) => <li key={l.id} className="break-words"><span className="numeral">{l.date}</span> · {l.author ?? 'Team'}: {l.note}</li>)}</ul>}
  </li>;
}

export function HostingerProjectTasks({ projectId }:{ projectId:string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey:['hostinger-tasks', projectId], queryFn:() => listHostingerTasks(projectId) });
  const refresh = () => { void qc.invalidateQueries({ queryKey:['hostinger-tasks', projectId] }); };
  const [form, setForm] = useState({ title:'', startDate:'', dueDate:'' });
  const create = useMutation({ mutationFn:() => createHostingerTask({ projectId, ...form, title:form.title.trim() }), onSuccess:() => { setForm({ title:'', startDate:'', dueDate:'' }); refresh(); toast.success('Task created.'); }, onError:(e:Error) => toast.error(e.message) });
  const d = q.data;
  return <section className="mt-8"><h2 className="font-semibold">Tasks</h2>
    {q.isLoading && <p className="loading-state text-muted-foreground mt-2 text-sm">Loading tasks…</p>}
    {q.error && <p role="alert" className="text-destructive mt-2 text-sm">{q.error.message}</p>}
    {d?.canManage && <form className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto_auto_auto]" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
      <Input aria-label="Task title" placeholder="New task title" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title:e.target.value }))} />
      <Input aria-label="Task start date" type="date" min={d.projectStart ?? undefined} max={d.projectEnd ?? undefined} value={form.startDate} onChange={(e) => setForm((f) => ({ ...f, startDate:e.target.value }))} />
      <Input aria-label="Task end date" type="date" min={form.startDate || d.projectStart || undefined} max={d.projectEnd ?? undefined} value={form.dueDate} onChange={(e) => setForm((f) => ({ ...f, dueDate:e.target.value }))} />
      <Button type="submit" disabled={create.isPending || form.title.trim().length < 2 || !form.startDate || !form.dueDate}>Add task</Button>
    </form>}
    {d && !d.projectEnd && d.canManage && <p className="text-muted-foreground mt-2 text-xs">Set the project planned completion date before adding tasks.</p>}
    {d && !d.tasks.length && <p className="text-muted-foreground mt-2 text-sm">No tasks yet.</p>}
    <ul className="mt-3 grid gap-3">{(d?.tasks ?? []).map((t) => <TaskRow key={t.id} t={t} canManage={d!.canManage} refresh={refresh} />)}</ul>
  </section>;
}
