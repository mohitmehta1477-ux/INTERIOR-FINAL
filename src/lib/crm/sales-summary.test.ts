import { describe, expect, it } from 'vitest';
import { salesSummary } from './sales-summary';
import type { LeadStatus } from './types';

const lead = (id: string, status: LeadStatus, assigned_to: string, next_follow_up: string | null = null) =>
  ({ id, name: id, status, assigned_to, next_follow_up, created_at: '2026-12-01T00:00:00Z' });

describe('sales dashboard summary', () => {
  it('splits counts per executive so heads see each person', () => {
    const s = salesSummary([lead('a', 'new', 'e1', '2026-12-03'), lead('b', 'lost', 'e1'), lead('c', 'qualified', 'e2', '2026-12-09')], '2026-12-03');
    expect(s.open).toBe(1);
    expect(s.due).toBe(1);
    expect(s.people.find((p) => p.id === 'e1')).toMatchObject({ open: 1, due: 1, lost: 1 });
    expect(s.people.find((p) => p.id === 'e2')).toMatchObject({ open: 0, qualified: 1 });
  });
});
