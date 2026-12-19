import { describe, expect, it, vi } from 'vitest';
import { syncSalesReporting, assertSalesReporting } from '../../deploy/hostinger/mysql/sales-hierarchy.mjs';

function database(twoManagers = false) {
  const people = [
    { id: 'head', title: 'Sales Head', is_head: 1, head_role: 1, is_active: 1, manager_id: null, manager_locked: 0 },
    { id: 'manager', title: 'Sales Manager', is_head: 0, head_role: 0, is_active: 1, manager_id: 'head', manager_locked: 1 },
    { id: 'executive', title: 'Sales Executive', is_head: 0, head_role: 0, is_active: 1, manager_id: 'head', manager_locked: 1 },
  ];
  if (twoManagers) people.push({ id: 'manager2', title: 'Sales Manager', is_head: 0, head_role: 0, is_active: 1, manager_id: 'head', manager_locked: 0 });
  const execute = vi.fn(async (sql: string, args: unknown[]) => {
    if (sql.includes('FROM departments')) return [[{ name: 'Sales', head_id: 'head' }]];
    if (sql.startsWith('SELECT department_id')) return [[{ department_id: 'sales' }]];
    if (sql.includes('COALESCE(d.title')) return [people];
    if (sql.startsWith('UPDATE profiles')) {
      const p = people.find((p) => p.id === args[2]);
      if (p) { p.manager_id = typeof args[0] === 'string' ? args[0] : null; p.manager_locked = Number(args[1]); }
    }
    return [[]];
  });
  return { execute, people };
}

describe('Hostinger sales reporting synchronization', () => {
  it('repairs legacy executive-to-head assignments and keeps managers under head', async () => {
    const c = database();
    await syncSalesReporting(c, 'sales');
    expect(c.people.find((p) => p.id === 'executive')?.manager_id).toBe('manager');
    expect(c.people.find((p) => p.id === 'manager')?.manager_id).toBe('head');
    expect(c.people.find((p) => p.id === 'head')?.manager_id).toBeNull();
  });
  it('does not invent or guess a manager when several managers are available', async () => {
    const c = database(true);
    await syncSalesReporting(c, 'sales');
    expect(c.people.find((p) => p.id === 'executive')?.manager_id).toBeNull();
  });
  it('preserves a valid manually selected manager', async () => {
    const c = database(true);
    const rep = c.people.find((p) => p.id === 'executive');
    if (!rep) throw new Error('Missing test executive');
    rep.manager_id = 'manager2';
    await syncSalesReporting(c, 'sales');
    expect(rep.manager_id).toBe('manager2');
    expect(rep.manager_locked).toBe(1);
  });
  it('blocks manual executive-to-head reassignment but permits manager', async () => {
    const c = database();
    await expect(assertSalesReporting(c, 'executive', 'head')).rejects.toThrow('reassign-out-of-scope');
    await expect(assertSalesReporting(c, 'executive', 'manager')).resolves.toBeUndefined();
  });
});