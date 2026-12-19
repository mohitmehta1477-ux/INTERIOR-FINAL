import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { db } from '@/lib/crm/db';
import { card } from './shared';

/** HR fills in or corrects employee IDs, missing ones first. */
export function EmployeeCodeTab() {
  const qc = useQueryClient();
  const team = useQuery({ queryKey: ['team'], queryFn: () => db.listEmployees() });
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [onlyMissing, setOnlyMissing] = useState(true);
  const save = useMutation({
    mutationFn: ({ id, code }: { id: string; code: string }) => db.updateEmployee(id, { employee_code: code.trim() || null }),
    onSuccess: (_r, v) => { toast.success('Employee ID saved'); setDraft((d) => { const n = { ...d }; delete n[v.id]; return n; }); void qc.invalidateQueries({ queryKey: ['team'] }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const rows = (team.data ?? []).filter((e) => !e.roles.includes('customer') && !e.roles.includes('vendor'))
    .filter((e) => !onlyMissing || !e.employee_code?.trim())
    .toSorted((a, b) => Number(!!a.employee_code) - Number(!!b.employee_code));
  return (
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-section">Employee IDs</h2>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} /> Show only missing</label>
      </div>
      <div className="mt-4 space-y-2">
        {rows.map((e) => {
          const value = draft[e.id] ?? e.employee_code ?? '';
          return (
            <div key={e.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-md border border-border p-2.5 sm:flex">
              <div className="min-w-0 sm:mr-auto"><p className="truncate font-medium">{e.full_name || e.email}</p><p className="text-muted-foreground truncate text-xs">{e.email}</p></div>
              <Input aria-label={`Employee ID for ${e.full_name || e.email}`} className="w-40" maxLength={100} placeholder="e.g. IHE-0042" value={value} onChange={(ev) => setDraft((d) => ({ ...d, [e.id]: ev.target.value }))} />
              <Button size="sm" disabled={save.isPending || value.trim() === (e.employee_code ?? '')} onClick={() => save.mutate({ id: e.id, code: value })}>Save</Button>
            </div>
          );
        })}
        {team.data && rows.length === 0 ? <p className="text-muted-foreground text-sm">{onlyMissing ? 'Every employee has an Employee ID.' : 'No employees yet.'}</p> : null}
        {team.isError ? <p className="text-destructive text-sm">Could not load employees.</p> : null}
      </div>
    </section>
  );
}
