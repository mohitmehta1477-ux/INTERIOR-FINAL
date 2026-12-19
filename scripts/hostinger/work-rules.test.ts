import { describe, it, expect } from 'vitest';
import { approvedOnTime, approvedUnits, isOverdue, monthlyProgress, monthlyTargets, performance, workDone } from '../../deploy/hostinger/mysql/social-rules.mjs';
import { hrPolicy, isLate, leaveBalances, leaveWorkingDays, leaveYear, payrollMonth, payslipFromStructure, shiftFor, structureProblem } from '../../deploy/hostinger/mysql/hr-rules.mjs';
import { taskDeleteBlock } from '../../deploy/hostinger/mysql/social-admin.mjs';
import { canDecideBudget, canRequestBudget } from '../../deploy/hostinger/mysql/ads-budget.mjs';

const now = new Date('2026-12-19T10:00:00Z');
const task = (over: Record<string, unknown>) => ({ status: 'assigned', deadline: '2026-12-18T10:00:00Z', approved_at: null, target: 4, delivered: 0, posts: 0, published: 0, quality: null, revisions: 0, submissions: 0, ...over });

describe('one rule for completed, overdue, on time and target units', () => {
  it('treats work as done from its final approval, whatever happens to publishing afterwards', () => {
    for (const status of ['approved', 'scheduled', 'published', 'completed']) expect(workDone(status)).toBe(true);
    for (const status of ['assigned', 'in_progress', 'submitted', 'under_review', 'head_review', 'revision_required']) expect(workDone(status)).toBe(false);
  });
  it('calls a task overdue only while it is unapproved and past its deadline', () => {
    expect(isOverdue(task({ status: 'in_progress' }), now)).toBe(true);
    expect(isOverdue(task({ status: 'head_review' }), now)).toBe(true);
    // Approved work waiting to be published is not late, although it is not "completed" yet.
    expect(isOverdue(task({ status: 'approved' }), now)).toBe(false);
    expect(isOverdue(task({ status: 'published' }), now)).toBe(false);
    expect(isOverdue(task({ status: 'in_progress', deadline: '2026-12-20T10:00:00Z' }), now)).toBe(false);
  });
  it('judges on time by the approval, not by when the task was closed', () => {
    expect(approvedOnTime(task({ status: 'completed', approved_at: '2026-12-17T09:00:00Z' }))).toBe(true);
    expect(approvedOnTime(task({ status: 'approved', approved_at: '2026-12-18T11:00:00Z' }))).toBe(false);
    expect(approvedOnTime(task({ status: 'submitted', approved_at: null }))).toBe(false);
  });
  it('counts only delivered units of approved work towards the employee target', () => {
    expect(approvedUnits(task({ status: 'submitted', delivered: 3 }))).toBe(0);
    expect(approvedUnits(task({ status: 'approved', delivered: 3 }))).toBe(3);
    const tasks = [task({ status: 'approved', target: 4, delivered: 3 }), task({ status: 'published', target: 2, delivered: 2 }), task({ status: 'submitted', target: 5, delivered: 5 })];
    // 11 units assigned; 3 + 2 approved and delivered; the submitted 5 are not approved yet.
    expect(monthlyTargets(tasks).work).toEqual({ assigned: 11, completed: 5, remaining: 6 });
  });
  it('counts a platform post once and only when the platform confirmed it', () => {
    const tasks = [task({ status: 'published', posts: 3, published: 2 }), task({ status: 'scheduled', posts: 1, published: 0 })];
    expect(monthlyTargets(tasks).publishing).toEqual({ assigned: 4, published: 2, remaining: 2 });
    // A stray higher count can never exceed the posts planned.
    expect(monthlyTargets([task({ posts: 1, published: 3 })]).publishing.published).toBe(1);
  });
  it('gives the same completed and overdue counts in the monthly progress', () => {
    const tasks = [task({ status: 'approved' }), task({ status: 'in_progress' }), task({ status: 'submitted', deadline: '2026-12-25T00:00:00Z' })];
    expect(monthlyProgress(tasks, now)).toMatchObject({ total: 3, completed: 1, overdue: 1, inProgress: 1, underReview: 1, percent: 33 });
  });
  it('scores approved work in the performance score even before it is closed', () => {
    const score = performance([task({ status: 'approved', approved_at: '2026-12-17T00:00:00Z', quality: 5, submissions: 1, target: 2, delivered: 2 })]);
    expect(score).toEqual({ completion: 30, onTime: 25, quality: 25, firstApproval: 10, target: 10, total: 100 });
    expect(performance([task({ status: 'submitted', delivered: 4 })]).target).toBe(0);
  });
});

const present = (d: string, check_in = '09:30') => ({ work_date: d, status: 'present', check_in });
describe('HRMS rules', () => {
  const policy = hrPolicy({ shifts: [{ id: 'day', name: 'Day', start: '09:30', end: '18:30', graceMinutes: 10 }, { id: 'late', name: 'Late', start: '12:00', end: '21:00', graceMinutes: 0 }], weekOffs: [0], leaveAllowance: { casual: 12, sick: 6, earned: 15, comp_off: 0 }, leaveYearStartMonth: 4, lateRule: { every: 3, deductDays: 0.5 } });
  it('falls back to safe defaults for a missing or broken policy', () => {
    expect(hrPolicy(null).shifts).toHaveLength(1);
    expect(hrPolicy('{bad').weekOffs).toEqual([0]);
    expect(hrPolicy({ shifts: [{ id: 'x', start: '25:00', end: '18:00' }] }).shifts[0]?.id).toBe('general');
  });
  it('marks a check-in late only after the shift start plus grace, against the employee\'s own shift', () => {
    expect(isLate('09:40', shiftFor(policy, 'day'))).toBe(false);
    expect(isLate('09:41', shiftFor(policy, 'day'))).toBe(true);
    expect(isLate('11:00', shiftFor(policy, 'late'))).toBe(false);
    expect(isLate(null, shiftFor(policy, 'day'))).toBe(false);
    expect(shiftFor(policy, 'unknown').id).toBe('day');
  });
  it('charges leave only for working days and keeps the balance per leave year', () => {
    const holidays = new Set(['2026-11-10']);
    // Sat 7 to Wed 11 Nov: Sunday 8 is a week-off and Tuesday 10 a holiday.
    expect(leaveWorkingDays('2026-11-07', '2026-11-11', policy.weekOffs, holidays)).toEqual(['2026-11-07', '2026-11-09', '2026-11-11']);
    expect(leaveYear('2026-11-10', 4)).toEqual({ from: '2026-04-01', to: '2027-03-31' });
    expect(leaveYear('2026-02-10', 4)).toEqual({ from: '2025-04-01', to: '2026-03-31' });
    const balances = leaveBalances(policy, [{ leave_type: 'casual', start_date: '2026-11-07', end_date: '2026-11-11', status: 'approved' }, { leave_type: 'casual', start_date: '2026-12-01', end_date: '2026-12-01', status: 'pending' }, { leave_type: 'sick', start_date: '2026-03-30', end_date: '2026-04-02', status: 'approved' }], leaveYear('2026-11-10', 4), holidays);
    expect(balances.find((b) => b.type === 'casual')).toEqual({ type: 'casual', allowed: 12, used: 3, pending: 1, left: 9 });
    // Only 1 and 2 April fall inside this leave year.
    expect(balances.find((b) => b.type === 'sick')).toMatchObject({ used: 2, left: 4 });
  });
  it('works out payable days from approved attendance, approved leave, holidays and week-offs', () => {
    const month = payrollMonth({ month: '2026-11-01', policy, shift: shiftFor(policy, 'day'), holidays: new Set(['2026-11-10']), joinedOn: '2026-01-01',
      attendance: [present('2026-11-02'), present('2026-11-03', '10:00'), present('2026-11-04', '10:05'), present('2026-11-05', '09:55'), { work_date: '2026-11-06', status: 'half_day', check_in: '09:30' }, { work_date: '2026-11-12', status: 'absent', check_in: null }],
      leaves: [{ leave_type: 'casual', start_date: '2026-11-20', end_date: '2026-11-21' }, { leave_type: 'unpaid', start_date: '2026-11-24', end_date: '2026-11-24' }] });
    expect(month).toMatchObject({ daysInMonth: 30, present: 4, halfDays: 1, paidLeave: 2, unpaidLeave: 1, holidays: 1, weekOffs: 5, absent: 1, lates: 3, lateDeduction: 0.5 });
    // 4 + 0.5 + 2 + 1 + 5 = 12.5, less half a day for three late arrivals.
    expect(month.paidDays).toBe(12);
    expect(month.lossOfPayDays).toBe(18);
  });
  it('pays nothing for days before the joining date', () => {
    const month = payrollMonth({ month: '2026-11-01', policy: hrPolicy(null), shift: shiftFor(policy, 'day'), holidays: new Set(), attendance: [], leaves: [], joinedOn: '2026-11-28' });
    // Sat 28 and Mon 30 are unmarked, Sun 29 is the only paid day.
    expect(month).toMatchObject({ beforeJoining: 27, weekOffs: 1, unmarked: 2, paidDays: 1 });
  });
  it('turns a reusable salary structure into a payslip whose rows add up exactly', () => {
    const structure = { earnings: [{ label: 'BASIC', kind: 'percent', value: 50 }, { label: 'HRA', kind: 'percent', value: 20 }], deductions: [{ label: 'PF', kind: 'percent_basic', value: 12 }, { label: 'Professional Tax', kind: 'fixed', value: 200 }] };
    expect(structureProblem(structure)).toBeNull();
    const slip = payslipFromStructure(structure, 30000, 14.5, 30);
    expect(slip).toEqual({ gross: 14500, deductions: 1070, net: 13430, earningRows: [{ label: 'BASIC', amount: 7250 }, { label: 'HRA', amount: 2900 }, { label: 'Special Allowance', amount: 4350 }], deductionRows: [{ label: 'PF', amount: 870 }, { label: 'Professional Tax', amount: 200 }] });
    const odd = payslipFromStructure(structure, 33333.33, 17, 31);
    expect(Math.round(odd.earningRows.reduce((sum, row) => sum + row.amount * 100, 0))).toBe(Math.round(odd.gross * 100));
    expect(payslipFromStructure(structure, 30000, 0, 30)).toMatchObject({ gross: 0, deductions: 0, net: 0 });
  });
  it('refuses a structure with no earnings, repeated names or more than 100% of gross', () => {
    expect(structureProblem({ earnings: [], deductions: [] })).toBe('Add at least one earning.');
    expect(structureProblem({ earnings: [{ label: 'Basic', kind: 'percent', value: 50 }, { label: 'BASIC', kind: 'fixed', value: 1 }], deductions: [] })).toBe('Each earning and deduction needs its own name.');
    expect(structureProblem({ earnings: [{ label: 'A', kind: 'percent', value: 70 }, { label: 'B', kind: 'percent', value: 40 }], deductions: [] })).toBe('Earnings add up to more than 100% of gross.');
  });
});

describe('delete and budget guards', () => {
  it('holds a task back while its campaign runs or a post is in progress', () => {
    expect(taskDeleteBlock({ campaignStatus: 'active', busyJobs: 0 })).toBe('campaign-running');
    expect(taskDeleteBlock({ campaignStatus: 'launching', busyJobs: 0 })).toBe('campaign-running');
    expect(taskDeleteBlock({ campaignStatus: 'paused', busyJobs: 1 })).toBe('publishing-in-progress');
    expect(taskDeleteBlock({ campaignStatus: 'paused', busyJobs: 0 })).toBeNull();
    expect(taskDeleteBlock({ campaignStatus: undefined, busyJobs: 0 })).toBeNull();
  });
  it('lets the employee or a reviewer ask for more budget, and only another reviewer approve', () => {
    expect(canRequestBudget({ employee: true, manager: false, taskStatus: 'approved', campaignStatus: 'active' })).toBe(true);
    expect(canRequestBudget({ employee: true, manager: false, taskStatus: 'approved', campaignStatus: 'draft' })).toBe(false);
    expect(canRequestBudget({ employee: false, manager: false, taskStatus: 'approved', campaignStatus: 'active' })).toBe(false);
    expect(canDecideBudget({ manager: true, requestedBy: 'a', actorId: 'b' })).toBe(true);
    expect(canDecideBudget({ manager: true, requestedBy: 'a', actorId: 'a' })).toBe(false);
    expect(canDecideBudget({ manager: false, requestedBy: 'a', actorId: 'b' })).toBe(false);
  });
});
