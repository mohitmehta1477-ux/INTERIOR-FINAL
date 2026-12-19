import { describe, expect, it } from 'vitest';
import { updateEmployee } from '../../deploy/hostinger/mysql/hr.mjs';

const actor = '00000000-0000-4000-8000-000000000001';
const target = '00000000-0000-4000-8000-000000000002';
function fixture(role: string) {
  const updates: unknown[][] = [];
  const c = {
    beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release: () => {},
    execute: async (sql: string, params: unknown[]) => {
      if (sql.includes('FROM hostinger_sessions')) return [[{ id: actor, email: 'hr@example.invalid' }]];
      if (sql.startsWith('SELECT role FROM user_roles')) return [[{ role }]];
      if (sql.includes('target_super')) return [[{ id: target, manager_id: null, department_id: null, target_super: 0 }]];
      if (sql.startsWith('UPDATE profiles')) { updates.push(params); return [{ affectedRows: 1 }]; }
      if (sql.startsWith('INSERT INTO audit_logs')) return [{ affectedRows: 1 }];
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  return { pool: { getConnection: async () => c }, updates };
}
describe('HR employee ID editing', () => {
  it('HR Head can fill an employee ID on an existing employee', async () => {
    const f = fixture('hr_head');
    await expect(updateEmployee(f.pool, 'a'.repeat(43), { id: target, changes: { employee_code: 'IHE-0042' } })).resolves.toEqual({ ok: true });
    expect(f.updates).toEqual([['IHE-0042', target]]);
  });
  it('an unrelated employee cannot assign another employee ID', async () => {
    const f = fixture('team_member');
    await expect(updateEmployee(f.pool, 'a'.repeat(43), { id: target, changes: { employee_code: 'IHE-0042' } })).rejects.toThrow('permission-denied');
    expect(f.updates).toHaveLength(0);
  });
});
