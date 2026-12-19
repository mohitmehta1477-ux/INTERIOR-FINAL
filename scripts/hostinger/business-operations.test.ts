import { describe, expect, it, vi } from 'vitest';
import { vendorItems, calculateBid, submitVendorBid, selectVendor } from '../../deploy/hostinger/mysql/vendors.mjs';
import { remainingStages } from '../../deploy/hostinger/mysql/money.mjs';
import { assertDateRange, assertEngineerActor } from '../../deploy/hostinger/mysql/execution-dates.mjs';
import { mayConfirm, confirmExecutionPayment } from '../../deploy/hostinger/mysql/finance.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';

const actor = { id: 'engineer', roles: ['team_member'] };
const project = { parent_project_id: 'design', owner_id: 'engineer', department_id: 'construction', end_date: null };
const engineer = { is_active: 1, department_id: 'construction', title: 'Site Engineer' };
function mockPool(roles: string[], execute: (sql: string, args: unknown[]) => unknown) {
  const connection = { beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn(), execute: vi.fn(async (sql, args) => execute(sql, args)) };
  const pool = { execute: vi.fn().mockResolvedValueOnce([[{ id: 'actor' }]]).mockResolvedValueOnce([roles.map(role => ({ role }))]), getConnection: vi.fn().mockResolvedValue(connection) };
  return { pool, connection, token: createSession().token };
}
describe('Hostinger execution rules', () => {
  it('returns only item identity and quantity to vendors, never customer rates', () => {
    expect(vendorItems([{ name: 'Woodwork', description: 'Cabinet', quantity: 2, unit: 'sqft', rate: 800, amount: 1600, gst: 18 }])).toEqual([{ index: 0, name: 'Woodwork', description: 'Cabinet', quantity: 2, unit: 'sqft' }]);
  });
  it('calculates vendor-owned prices without customer rates', () => {
    expect(calculateBid([{ quantity: '3', rate: 9999 }, { quantity: '2' }], ['0.10', '10.25'])).toBe('20.80');
    expect(() => calculateBid([{ quantity: 1 }], ['0'])).toThrow('invalid-item-rate');
  });
  it('requires a rate for every item', () => {
    expect(() => calculateBid([{ quantity: 1 }, { quantity: 1 }], ['20'])).toThrow('fill-every-item-rate');
  });
  it('creates only remaining named quote stages and omits the advance', () => {
    expect(remainingStages({ total_amount: '100.00', advance_amount: '30.00', payment_schedule: [{ stage: 'Advance to start work', amount: 30 }, { stage: 'Walls', amount: 35 }, { stage: 'Completion', amount: 35 }] })).toEqual([{ stage: 'Walls', amount: '35' }, { stage: 'Completion', amount: '35' }]);
  });
  it('creates no stages when the advance is the whole payment', () => {
    expect(remainingStages({ total_amount: '100.00', advance_amount: '100.00', payment_schedule: [] })).toEqual([]);
  });
  it('rejects unnamed and mismatched remaining stages', () => {
    expect(() => remainingStages({ total_amount: '100', advance_amount: '30', payment_schedule: [{}, { stage: '', amount: 70 }] })).toThrow('payment-stage-name-required');
    expect(() => remainingStages({ total_amount: '100', advance_amount: '30', payment_schedule: [{}, { stage: 'Finish', amount: 60 }] })).toThrow('payment-stage-balance-mismatch');
  });
  it('allows only the assigned Site Engineer to enter execution dates', () => {
    expect(() => assertEngineerActor(actor, project, engineer)).not.toThrow();
    expect(() => assertEngineerActor({ id: 'someone-else', roles: ['team_member'] }, project, engineer)).toThrow('assigned-site-engineer-required');
    expect(() => assertEngineerActor({ ...actor, roles: ['sales_executive'] }, project, engineer)).toThrow('assigned-site-engineer-required');
    expect(() => assertEngineerActor(actor, project, { ...engineer, title: 'Designer' })).toThrow('assigned-site-engineer-required');
  });
  it('locks saved completion dates', () => {
    expect(() => assertEngineerActor(actor, { ...project, end_date: '2026-11-01' }, engineer)).toThrow('execution-dates-locked');
  });
  it('rejects invalid calendar dates and inverted ranges', () => {
    expect(() => assertDateRange('2026-02-30', '2026-03-01')).toThrow('valid-date-required');
    expect(() => assertDateRange('2026-11-02', '2026-11-01')).toThrow('end-before-start');
  });
  it('denies delivery roles and unassigned Finance staff payment confirmation', () => {
    expect(mayConfirm({ id: 'a', roles: ['team_member'] }, 'a')).toBe(false);
    expect(mayConfirm({ id: 'a', roles: ['finance_executive'] }, 'b')).toBe(false);
    expect(mayConfirm({ id: 'a', roles: ['finance_executive'] }, 'a')).toBe(true);
  });
  it('returns the stored child on payment-confirmation retry without another write', async () => {
    const { pool, connection, token } = mockPool(['finance_head'], () => [[{ id: 'request', status: 'confirmed', project_id: 'execution-child' }]]);
    expect(await confirmExecutionPayment(pool, token, 'request')).toEqual({ alreadyPaid: true, projectId: 'execution-child' });
    expect(connection.execute).toHaveBeenCalledTimes(1);
    expect(connection.commit).toHaveBeenCalledTimes(1);
  });
  it('rolls back a bid when pincode eligibility is denied', async () => {
    const { pool, connection, token } = mockPool(['vendor'], (sql) => sql.startsWith('SELECT id,quotation_id') ? [[{ id: 'project', selected_vendor_id: null }]] : [[]]);
    await expect(submitVendorBid(pool, token, 'project', ['10'])).rejects.toThrow('quotation-not-open');
    expect(connection.rollback).toHaveBeenCalledOnce();
    expect(connection.commit).not.toHaveBeenCalled();
    expect(connection.execute.mock.calls.some(([sql]) => sql.startsWith('INSERT'))).toBe(false);
  });
  it('does not permit Super Admin or another role to award without Construction Head responsibility', async () => {
    const { pool, connection, token } = mockPool(['super_admin'], (sql) => sql.startsWith('SELECT id,name') ? [[{ id: 'project' }]] : [[]]);
    await expect(selectVendor(pool, token, 'project', 'vendor')).rejects.toThrow('construction-head-required');
    expect(connection.rollback).toHaveBeenCalledOnce();
  });
});