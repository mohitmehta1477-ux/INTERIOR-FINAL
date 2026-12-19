import { isClosed, type Lead } from './types';

type Row = Pick<Lead, 'id' | 'name' | 'status' | 'assigned_to' | 'next_follow_up' | 'created_at'>;

/** Counts for the sales dashboard; leads arrive already scoped by the server. */
export function salesSummary<T extends Row>(leads: T[], today: string) {
  const isDue = (l: T) => !isClosed(l.status) && !!l.next_follow_up && l.next_follow_up <= today;
  const month = today.slice(0, 7);
  const byPerson = new Map<string | null, { id: string | null; open: number; due: number; qualified: number; lost: number }>();
  for (const l of leads) {
    const key = l.assigned_to ?? null;
    const p = byPerson.get(key) ?? { id: key, open: 0, due: 0, qualified: 0, lost: 0 };
    if (!isClosed(l.status)) p.open++;
    if (isDue(l)) p.due++;
    if (l.status === 'qualified') p.qualified++;
    if (l.status === 'lost') p.lost++;
    byPerson.set(key, p);
  }
  return {
    open: leads.filter((l) => !isClosed(l.status)).length,
    due: leads.filter(isDue).length,
    qualified: leads.filter((l) => l.status === 'qualified').length,
    lost: leads.filter((l) => l.status === 'lost').length,
    newThisMonth: leads.filter((l) => (l.created_at ?? '').slice(0, 7) === month).length,
    people: [...byPerson.values()].toSorted((a, b) => b.open - a.open),
    dueLeads: leads.filter(isDue).toSorted((a, b) => (a.next_follow_up ?? '').localeCompare(b.next_follow_up ?? '')),
  };
}
