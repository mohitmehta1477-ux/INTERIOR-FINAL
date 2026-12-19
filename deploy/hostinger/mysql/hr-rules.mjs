/** HRMS rules that need no database: shift and late attendance, leave balances, the month's payable days and the
 * payslip a reusable salary structure gives. Money is worked in paise so totals always add up. */

export const LEAVE_TYPES = ['casual', 'sick', 'earned', 'unpaid', 'comp_off'];
/** Leave that is paid when approved; unpaid leave is always loss of pay. */
export const PAID_LEAVE = ['casual', 'sick', 'earned', 'comp_off'];
export const DEFAULT_SHIFT = { id: 'general', name: 'General shift', start: '09:30', end: '18:30', graceMinutes: 10 };
export const DEFAULT_POLICY = {
  shifts: [DEFAULT_SHIFT], weekOffs: [0],
  leaveAllowance: { casual: 12, sick: 6, earned: 15, comp_off: 0 }, leaveYearStartMonth: 1,
  // Every `every` late arrivals in a month take `deductDays` of pay; every = 0 switches the rule off.
  lateRule: { every: 0, deductDays: 0.5 },
};
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const whole = (value, low, high, fallback) => { const n = Number(value); return Number.isFinite(n) && n >= low && n <= high ? n : fallback; };

/** The saved company policy (JSON text or object) with every gap filled from the defaults. */
export function hrPolicy(raw) {
  let saved = {};
  try { saved = (typeof raw === 'string' ? JSON.parse(raw) : raw) ?? {}; } catch { saved = {}; }
  const shifts = (Array.isArray(saved.shifts) ? saved.shifts : []).filter((s) => s && typeof s.id === 'string' && s.id && TIME.test(s.start ?? '') && TIME.test(s.end ?? ''))
    .map((s) => ({ id: s.id.slice(0, 36), name: String(s.name ?? '').trim().slice(0, 80) || 'Shift', start: s.start, end: s.end, graceMinutes: Math.round(whole(s.graceMinutes, 0, 240, 0)) }));
  const offs = Array.isArray(saved.weekOffs) ? [...new Set(saved.weekOffs.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))] : DEFAULT_POLICY.weekOffs;
  const allowance = Object.fromEntries(PAID_LEAVE.map((type) => [type, whole(saved.leaveAllowance?.[type], 0, 366, DEFAULT_POLICY.leaveAllowance[type])]));
  return {
    shifts: shifts.length ? shifts : [DEFAULT_SHIFT], weekOffs: offs, leaveAllowance: allowance,
    leaveYearStartMonth: Math.round(whole(saved.leaveYearStartMonth, 1, 12, 1)),
    lateRule: { every: Math.round(whole(saved.lateRule?.every, 0, 31, 0)), deductDays: whole(saved.lateRule?.deductDays, 0, 5, 0.5) },
  };
}
/** The shift an employee works: the one assigned to them, else the first of the policy. */
export const shiftFor = (policy, shiftId) => policy.shifts.find((s) => s.id === shiftId) ?? policy.shifts[0];
/** Late = checked in after the shift start plus its grace minutes. No check-in time is never late. */
export const isLate = (checkIn, shift) => TIME.test(String(checkIn ?? '').slice(0, 5)) && minutes(String(checkIn).slice(0, 5)) > minutes(shift.start) + shift.graceMinutes;

const DAY = 86400000;
const at = (day) => Date.parse(`${day}T00:00:00Z`);
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
/** Every day from `from` to `to`, both included, as 'YYYY-MM-DD'. */
export function daysBetween(from, to) {
  const out = [];
  for (let ms = at(from); ms <= at(to) && out.length < 800; ms += DAY) out.push(iso(ms));
  return out;
}
const weekday = (day) => new Date(at(day)).getUTCDay();
/** The days of a leave that are working days: week-offs and company holidays inside it cost no leave. */
export const leaveWorkingDays = (start, end, weekOffs, holidays) => daysBetween(start, end).filter((day) => !weekOffs.includes(weekday(day)) && !holidays.has(day));

/** The leave year that holds `day`: { from, to } as 'YYYY-MM-DD'. */
export function leaveYear(day, startMonth) {
  const year = Number(day.slice(0, 4)), month = Number(day.slice(5, 7));
  const first = month >= startMonth ? year : year - 1;
  return { from: iso(Date.UTC(first, startMonth - 1, 1)), to: iso(Date.UTC(first + 1, startMonth - 1, 1) - DAY) };
}
/** Per paid leave type: allowed for the year, used (approved), pending (awaiting a decision) and left.
 * leaves: [{ leave_type, start_date, end_date, status }]. Only the working days inside the leave year count. */
export function leaveBalances(policy, leaves, year, holidays) {
  const count = (type, status) => leaves.filter((l) => l.leave_type === type && l.status === status)
    .reduce((sum, l) => sum + leaveWorkingDays(l.start_date < year.from ? year.from : l.start_date, l.end_date > year.to ? year.to : l.end_date, policy.weekOffs, holidays).length, 0);
  return PAID_LEAVE.map((type) => {
    const allowed = policy.leaveAllowance[type], used = count(type, 'approved'), pending = count(type, 'pending');
    return { type, allowed, used, pending, left: Math.max(0, allowed - used) };
  });
}

/** The month's payable days from approved attendance, approved leave, holidays and the company policy.
 * month: 'YYYY-MM-01'. attendance: approved rows [{ work_date, status, check_in }]. leaves: approved [{ leave_type, start_date, end_date }].
 * A working day with no approved attendance and no approved leave is loss of pay; so is a day before joining. */
export function payrollMonth({ month, policy, shift, attendance, leaves, holidays, joinedOn = null }) {
  const first = at(month), next = Date.UTC(new Date(first).getUTCFullYear(), new Date(first).getUTCMonth() + 1, 1);
  const days = daysBetween(iso(first), iso(next - DAY));
  const byDay = new Map(attendance.map((row) => [String(row.work_date).slice(0, 10), row]));
  const leaveOn = (day) => leaves.find((l) => l.start_date <= day && day <= l.end_date);
  const sum = { daysInMonth: days.length, present: 0, workFromHome: 0, halfDays: 0, paidLeave: 0, unpaidLeave: 0, holidays: 0, weekOffs: 0, absent: 0, unmarked: 0, beforeJoining: 0, lates: 0 };
  for (const day of days) {
    if (joinedOn && day < joinedOn) { sum.beforeJoining += 1; continue; }
    const row = byDay.get(day), leave = leaveOn(day);
    const status = row?.status ?? (holidays.has(day) ? 'holiday' : policy.weekOffs.includes(weekday(day)) ? 'week_off' : leave ? 'leave' : 'unmarked');
    if (row && ['present', 'half_day'].includes(row.status) && isLate(row.check_in, shift)) sum.lates += 1;
    if (status === 'present') sum.present += 1;
    else if (status === 'work_from_home') sum.workFromHome += 1;
    else if (status === 'half_day') sum.halfDays += 1;
    else if (status === 'holiday') sum.holidays += 1;
    else if (status === 'week_off') sum.weekOffs += 1;
    else if (status === 'leave') { if (!leave) sum.unmarked += 1; else if (!PAID_LEAVE.includes(leave.leave_type)) sum.unpaidLeave += 1; else sum.paidLeave += 1; }
    else if (status === 'absent') sum.absent += 1;
    else sum.unmarked += 1;
  }
  const lateDeduction = policy.lateRule.every > 0 ? Math.floor(sum.lates / policy.lateRule.every) * policy.lateRule.deductDays : 0;
  const earned = sum.present + sum.workFromHome + sum.halfDays * 0.5 + sum.paidLeave + sum.holidays + sum.weekOffs;
  const paidDays = Math.max(0, earned - lateDeduction);
  return { ...sum, lateDeduction, paidDays, lossOfPayDays: sum.daysInMonth - paidDays };
}

const paise = (amount) => Math.round(Number(amount) * 100);
const rupees = (rows) => rows.map((row) => ({ label: row.label, amount: row.amount / 100 }));
/** A reusable salary structure: earnings as a share of gross or a fixed monthly amount, deductions as a share of
 * BASIC or gross, or a fixed amount. Returns null when it is usable, otherwise what is wrong in plain words. */
export function structureProblem(structure) {
  const earnings = structure?.earnings ?? [], deductions = structure?.deductions ?? [];
  if (!earnings.length) return 'Add at least one earning.';
  const labels = [...earnings, ...deductions].map((row) => String(row.label).trim().toUpperCase());
  if (new Set(labels).size !== labels.length) return 'Each earning and deduction needs its own name.';
  if (earnings.filter((row) => row.kind === 'percent').reduce((sum, row) => sum + Number(row.value), 0) > 100.0001) return 'Earnings add up to more than 100% of gross.';
  return null;
}
/** The payslip rows for one month: gross is paid for `paidDays` of `daysInMonth`; what the listed earnings leave of it
 * goes to "Special Allowance", so earnings always equal the earned gross. A fixed deduction is taken in full. */
export function payslipFromStructure(structure, monthlyGross, paidDays, daysInMonth) {
  const share = daysInMonth > 0 ? Math.min(1, Math.max(0, paidDays / daysInMonth)) : 0;
  const gross = Math.round(paise(monthlyGross) * share);
  const earnings = [];
  let used = 0;
  for (const row of structure.earnings) {
    const amount = Math.min(gross - used, row.kind === 'percent' ? Math.round(gross * Number(row.value) / 100) : Math.round(paise(row.value) * share));
    if (amount > 0) { earnings.push({ label: row.label, amount }); used += amount; }
  }
  if (gross - used > 0) earnings.push({ label: 'Special Allowance', amount: gross - used });
  const basic = earnings.filter((row) => row.label.toUpperCase() === 'BASIC').reduce((sum, row) => sum + row.amount, 0);
  const deductions = [];
  for (const row of structure.deductions ?? []) {
    const amount = row.kind === 'percent_basic' ? Math.round(basic * Number(row.value) / 100) : row.kind === 'percent_gross' ? Math.round(gross * Number(row.value) / 100) : gross > 0 ? paise(row.value) : 0;
    const available = gross - deductions.reduce((total, item) => total + item.amount, 0);
    if (amount > 0 && available > 0) deductions.push({ label: row.label, amount: Math.min(available, amount) });
  }
  const taken = Math.min(gross, deductions.reduce((sum, row) => sum + row.amount, 0));
  return { gross: gross / 100, deductions: taken / 100, net: (gross - taken) / 100, earningRows: rupees(earnings), deductionRows: rupees(deductions) };
}
