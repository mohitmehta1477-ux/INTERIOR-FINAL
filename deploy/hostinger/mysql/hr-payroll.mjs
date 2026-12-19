import { assertOpenPeriod, assertAttendanceEditable } from './payroll-lock.mjs';
/** Node-only: HRMS policy (shift timings, week-offs, leave allowances, late rule), leave balances, attendance correction
 * requests, reusable salary structures and payroll worked out from approved attendance, approved leave and holidays.
 * Salary structures, pay set-up and payroll are HR only; finalising a slip is the HR Head's or Super Admin's review. */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withTransaction } from './transaction.mjs';
import { canManage, canView, date, day, isHr, isHrHead, iso, lockPerson, marks, month, monthEnd, notifyUsers, optText, staff, teamScope, usersWithRoles, uuid, visibleFilter, indiaNow } from './hr-shared.mjs';
import { DEFAULT_POLICY, PAID_LEAVE, hrPolicy, isLate, leaveBalances, leaveWorkingDays, leaveYear, payrollMonth, payslipFromStructure, shiftFor, structureProblem } from './hr-rules.mjs';

const SETTING = 'hr_policy';
const missing = (error) => error?.code === 'ER_NO_SUCH_TABLE';
/** A table from the latest import that this database does not have yet simply holds nothing. */
async function quiet(c, sql, values = []) { try { const [rows] = await c.execute(sql, values); return rows; } catch (error) { if (missing(error)) return []; throw error; } }
const needTable = (error) => { if (missing(error)) throw new Error('hr-tables-missing', { cause: error }); throw error; };
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const audit = (c, a, type, id, label, action, value) => c.execute('INSERT INTO audit_logs (id, actor_id, entity_type, entity_id, entity_label, action, field_name, new_value) VALUES (?,?,?,?,?,?,?,?)', [randomUUID(), a.id, type, id, label, action, 'details', JSON.stringify(value)]);

export async function readHrPolicy(c) {
  const [rows] = await c.execute('SELECT value FROM app_settings WHERE `key` = ?', [SETTING]);
  return hrPolicy(rows[0]?.value);
}
async function holidaySet(c, from, to) {
  const [rows] = await c.execute('SELECT holiday_date FROM holidays WHERE holiday_date >= ? AND holiday_date <= ?', [from, to]);
  return new Set(rows.map((r) => day(r.holiday_date)));
}
async function shiftIds(c) { return new Map((await quiet(c, 'SELECT user_id,shift_id FROM hostinger_employee_pay')).map((r) => [r.user_id, r.shift_id])); }

/** The company policy everyone works to, and the signed-in person's own shift. */
export async function getHrPolicy(pool, token) {
  const a = await staff(pool, token);
  const policy = await readHrPolicy(pool);
  return { policy, canEdit: isHrHead(a), myShift: shiftFor(policy, (await shiftIds(pool)).get(a.id)) };
}
const policyShape = z.object({
  shifts: z.array(z.object({ id: z.string().trim().min(1).max(36), name: z.string().trim().min(1).max(80), start: hhmm, end: hhmm, graceMinutes: z.number().int().min(0).max(240) }).strict()).min(1).max(12),
  weekOffs: z.array(z.number().int().min(0).max(6)).max(6),
  leaveAllowance: z.object(Object.fromEntries(PAID_LEAVE.map((type) => [type, z.number().min(0).max(366)]))).strict(),
  leaveYearStartMonth: z.number().int().min(1).max(12),
  lateRule: z.object({ every: z.number().int().min(0).max(31), deductDays: z.number().min(0).max(5) }).strict(),
}).strict();
export async function saveHrPolicy(pool, token, input) {
  const d = policyShape.parse(input);
  if (new Set(d.shifts.map((s) => s.id)).size !== d.shifts.length) throw new Error('hr-policy-invalid');
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!isHrHead(a)) throw new Error('permission-denied');
    await c.execute('INSERT INTO app_settings (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = UTC_TIMESTAMP(6)', [SETTING, JSON.stringify(d)]);
    await audit(c, a, 'hr_policy', a.id, 'HR policy', 'update', d);
    return { policy: hrPolicy(d) };
  });
}

/** Marks a row late against its employee's shift. Used by the attendance list. */
export async function lateMarker(c) {
  const policy = await readHrPolicy(c), shifts = await shiftIds(c);
  return (userId, row) => ['present', 'half_day'].includes(row.status) && isLate(row.check_in, shiftFor(policy, shifts.get(userId)));
}

async function balancesFor(c, userId, today) {
  const policy = await readHrPolicy(c), year = leaveYear(today, policy.leaveYearStartMonth);
  const [rows] = await c.execute("SELECT leave_type,start_date,end_date,status FROM leave_requests WHERE user_id = ? AND status IN ('approved','pending') AND end_date >= ? AND start_date <= ?", [userId, year.from, year.to]);
  const leaves = rows.map((r) => ({ leave_type: r.leave_type, start_date: day(r.start_date), end_date: day(r.end_date), status: r.status }));
  return { policy, year, holidays: await holidaySet(c, year.from, year.to), balances: null, leaves };
}
/** Leave balances for the running leave year: own, or an employee the person may view. */
export async function listLeaveBalances(pool, token, input) {
  const d = z.object({ userId: uuid.optional(), on: date.optional() }).strict().parse(input ?? {});
  const a = await staff(pool, token);
  const target = d.userId ?? a.id;
  if (!canView(await teamScope(pool, a), a, target)) throw new Error('permission-denied');
  const b = await balancesFor(pool, target, d.on ?? indiaNow().today);
  return { userId: target, year: b.year, balances: leaveBalances(b.policy, b.leaves, b.year, b.holidays) };
}
/** Refuses a paid leave longer than what is left (approved and waiting requests both count). Types with no allowance set are not limited. */
export async function assertLeaveBalance(c, userId, leave) {
  if (!PAID_LEAVE.includes(leave.leave_type)) return;
  const b = await balancesFor(c, userId, leave.start_date);
  if (leave.end_date > b.year.to) {
    const next = new Date(Date.parse(b.year.to + 'T00:00:00Z') + 86400000).toISOString().slice(0,10);
    await assertLeaveBalance(c, userId, { ...leave, start_date: next });
  }
  const row = leaveBalances(b.policy, b.leaves, b.year, b.holidays).find((x) => x.type === leave.leave_type);
  if (!row || row.allowed <= 0) return;
  const asked = leaveWorkingDays(leave.start_date, leave.end_date > b.year.to ? b.year.to : leave.end_date, b.policy.weekOffs, b.holidays).length;
  if (asked > row.left - row.pending) throw new Error('leave-balance-short');
}
const LEAVE_NOTE = 'Approved leave (';
/** Keeps attendance in step with a leave decision: an approved leave marks its working days as leave (days already
 * approved in attendance are left alone); a leave that is no longer approved takes those marks away again. */
export async function syncLeaveAttendance(c, leave, actorId, approved) {
  const from = day(leave.start_date), to = day(leave.end_date);
  await c.execute(`DELETE FROM attendance WHERE user_id = ? AND work_date >= ? AND work_date <= ? AND status = 'leave' AND approved_at IS NULL AND notes LIKE '${LEAVE_NOTE}%'`, [leave.user_id, from, to]);
  if (!approved) return 0;
  const policy = await readHrPolicy(c);
  const days = leaveWorkingDays(from, to, policy.weekOffs, await holidaySet(c, from, to));
  let marked = 0;
  for (const workDate of days) {
    const [cur] = await c.execute('SELECT id, approved_at FROM attendance WHERE user_id = ? AND work_date = ? FOR UPDATE', [leave.user_id, workDate]);
    if (cur[0]?.approved_at) continue;
    const note = `${LEAVE_NOTE}${leave.leave_type})`;
    if (cur[0]) await c.execute("UPDATE attendance SET status = 'leave', notes = ?, marked_by = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?", [note, actorId, cur[0].id]);
    else await c.execute("INSERT INTO attendance (id,user_id,work_date,status,notes,marked_by) VALUES (?,?,?,'leave',?,?)", [randomUUID(), leave.user_id, workDate, note, actorId]);
    marked += 1;
  }
  return marked;
}

// ---------- Attendance correction requests ----------
const STATUS = z.enum(['present', 'absent', 'half_day', 'leave', 'holiday', 'week_off', 'work_from_home']);
const correctionShape = (r) => ({ id: r.id, user_id: r.user_id, work_date: day(r.work_date), requested_status: r.requested_status, requested_check_in: r.requested_check_in, requested_check_out: r.requested_check_out, reason: r.reason, status: r.status, decided_by: r.decided_by, decision_note: r.decision_note, created_at: iso(r.created_at) });
export async function listAttendanceCorrections(pool, token) {
  const a = await staff(pool, token);
  const f = await visibleFilter(pool, a, 'user_id');
  return (await quiet(pool, `SELECT * FROM hostinger_attendance_corrections WHERE ${f.sql} ORDER BY created_at DESC LIMIT 500`, f.params)).map(correctionShape);
}
/** An employee asks for one of their own days to be corrected; nothing changes until it is approved. */
export async function requestAttendanceCorrection(pool, token, input) {
  const d = z.object({ work_date: date, status: STATUS, check_in: hhmm.nullable().default(null), check_out: hhmm.nullable().default(null), reason: z.string().trim().min(3).max(1000) }).strict().parse(input);
  if (d.work_date > indiaNow().today) throw new Error('correction-future');
  if (d.check_in && d.check_out && d.check_out <= d.check_in) throw new Error('correction-times');
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    await lockPerson(c, a.id);
    await assertOpenPeriod(c, a.id, d.work_date);
    try {
      const [open] = await c.execute("SELECT id FROM hostinger_attendance_corrections WHERE user_id = ? AND work_date = ? AND status = 'pending'", [a.id, d.work_date]);
      if (open.length) throw new Error('correction-pending');
      const id = randomUUID();
      await c.execute('INSERT INTO hostinger_attendance_corrections (id,user_id,work_date,requested_status,requested_check_in,requested_check_out,reason) VALUES (?,?,?,?,?,?,?)', [id, a.id, d.work_date, d.status, d.check_in, d.check_out, d.reason]);
      const [me] = await c.execute('SELECT manager_id FROM profiles WHERE id = ?', [a.id]);
      await notifyUsers(c, [me[0]?.manager_id, ...await usersWithRoles(c, ['hr_head', 'hr_executive'])].filter((x) => x !== a.id), 'Attendance correction requested', `${a.fullName ?? 'An employee'} asked to correct ${d.work_date} to ${d.status.replaceAll('_', ' ')}. Reason: ${d.reason}`, '/hrms');
      return { id };
    } catch (error) { return needTable(error); }
  });
}
/** HR or the employee's reporting line decides; an approved request rewrites that day, also when the month was already approved. */
export async function decideAttendanceCorrection(pool, token, input) {
  const d = z.object({ id: uuid, status: z.enum(['approved', 'rejected']), note: optText(1000) }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    let rows;
    try { [rows] = await c.execute('SELECT * FROM hostinger_attendance_corrections WHERE id = ? FOR UPDATE', [d.id]); } catch (error) { return needTable(error); }
    const r = rows[0];
    if (!r) throw new Error('record-not-found');
    if (r.user_id === a.id || !canManage(await teamScope(c, a), a, r.user_id)) throw new Error('permission-denied');
    if (r.status !== 'pending') throw new Error('correction-decided');
    await c.execute('UPDATE hostinger_attendance_corrections SET status = ?, decided_by = ?, decided_at = UTC_TIMESTAMP(6), decision_note = ? WHERE id = ?', [d.status, a.id, d.note, d.id]);
    const workDate = day(r.work_date);
    if (d.status === 'approved') {
      await lockPerson(c, r.user_id);
      await assertAttendanceEditable(c, r.user_id, workDate);
      const [cur] = await c.execute('SELECT id,status,check_in,check_out FROM attendance WHERE user_id = ? AND work_date = ? FOR UPDATE', [r.user_id, workDate]);
      const note = `Corrected on request: ${r.reason}`.slice(0, 1000);
      if (cur[0]) await c.execute('UPDATE attendance SET status = ?, check_in = ?, check_out = ?, notes = ?, marked_by = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [r.requested_status, r.requested_check_in, r.requested_check_out, note, a.id, cur[0].id]);
      else await c.execute('INSERT INTO attendance (id,user_id,work_date,status,check_in,check_out,notes,marked_by) VALUES (?,?,?,?,?,?,?,?)', [randomUUID(), r.user_id, workDate, r.requested_status, r.requested_check_in, r.requested_check_out, note, a.id]);
      await audit(c, a, 'attendance', r.user_id, workDate, 'correction', { from: cur[0] ? { status: cur[0].status, check_in: cur[0].check_in, check_out: cur[0].check_out } : null, to: { status: r.requested_status, check_in: r.requested_check_in, check_out: r.requested_check_out } });
    }
    await notifyUsers(c, [r.user_id], `Attendance correction ${d.status}`, `Your request for ${workDate} was ${d.status}.${d.note ? ` Note: ${d.note}` : ''}`, '/my-hr');
    return { ok: true };
  });
}

// ---------- Salary structures and pay set-up (HR only) ----------
const label = z.string().trim().min(1).max(80);
const structureShape = z.object({
  id: uuid.optional(), name: z.string().trim().min(2).max(120),
  earnings: z.array(z.object({ label, kind: z.enum(['percent', 'fixed']), value: z.number().finite().min(0).max(1e9) }).strict()).min(1).max(20),
  deductions: z.array(z.object({ label, kind: z.enum(['percent_basic', 'percent_gross', 'fixed']), value: z.number().finite().min(0).max(1e9) }).strict()).max(20).default([]),
}).strict();
const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };
const structureOut = (r) => { const d = parse(r.details_json) ?? {}; return { id: r.id, name: r.name, earnings: d.earnings ?? [], deductions: d.deductions ?? [], updated_at: iso(r.updated_at) }; };
async function hr(c, token) { const a = await staff(c, token); if (!isHr(a)) throw new Error('permission-denied'); return a; }
export async function listSalaryStructures(pool, token) {
  await hr(pool, token);
  try {
    const [rows] = await pool.execute('SELECT id,name,details_json,updated_at FROM hostinger_salary_structures ORDER BY name LIMIT 200');
    const [used] = await pool.execute('SELECT structure_id, COUNT(*) n FROM hostinger_employee_pay WHERE structure_id IS NOT NULL GROUP BY structure_id');
    return { ready: true, structures: rows.map((r) => ({ ...structureOut(r), employees: Number(used.find((u) => u.structure_id === r.id)?.n ?? 0) })) };
  } catch (error) { if (missing(error)) return { ready: false, structures: [] }; throw error; }
}
export async function saveSalaryStructure(pool, token, input) {
  const d = structureShape.parse(input);
  if (structureProblem(d)) throw new Error('salary-structure-invalid');
  return withTransaction(pool, async (c) => {
    const a = await hr(c, token);
    const id = d.id ?? randomUUID(), details = JSON.stringify({ earnings: d.earnings, deductions: d.deductions });
    try {
      const [same] = await c.execute('SELECT id FROM hostinger_salary_structures WHERE name = ? AND id <> ?', [d.name, id]);
      if (same.length) throw new Error('salary-structure-name-taken');
      if (d.id) { const [r] = await c.execute('UPDATE hostinger_salary_structures SET name = ?, details_json = ? WHERE id = ?', [d.name, details, id]); if (!r.affectedRows) { const [there] = await c.execute('SELECT id FROM hostinger_salary_structures WHERE id = ?', [id]); if (!there.length) throw new Error('record-not-found'); } }
      else await c.execute('INSERT INTO hostinger_salary_structures (id,name,details_json,created_by) VALUES (?,?,?,?)', [id, d.name, details, a.id]);
    } catch (error) { return needTable(error); }
    await audit(c, a, 'salary_structure', id, d.name, d.id ? 'update' : 'create', { earnings: d.earnings.length, deductions: d.deductions.length });
    return { id };
  });
}
export async function deleteSalaryStructure(pool, token, input) {
  const { id } = z.object({ id: uuid }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!isHrHead(a)) throw new Error('permission-denied');
    const [rows] = await c.execute('SELECT name FROM hostinger_salary_structures WHERE id = ? FOR UPDATE', [id]);
    if (!rows[0]) throw new Error('record-not-found');
    const [used] = await c.execute('SELECT 1 FROM hostinger_employee_pay WHERE structure_id = ? LIMIT 1', [id]);
    if (used.length) throw new Error('salary-structure-in-use');
    await c.execute('DELETE FROM hostinger_salary_structures WHERE id = ?', [id]);
    await audit(c, a, 'salary_structure', id, rows[0].name, 'delete', {});
    return { ok: true };
  });
}
export async function listEmployeePay(pool, token) {
  await hr(pool, token);
  const rows = await quiet(pool, 'SELECT user_id,structure_id,monthly_gross,shift_id FROM hostinger_employee_pay');
  return { pay: rows.map((r) => ({ user_id: r.user_id, structure_id: r.structure_id ?? null, monthly_gross: Number(r.monthly_gross), shift_id: r.shift_id ?? null })) };
}
export async function saveEmployeePay(pool, token, input) {
  const d = z.object({ user_id: uuid, structure_id: uuid.nullable(), monthly_gross: z.number().finite().min(0).max(1e9), shift_id: z.string().trim().max(36).nullable() }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await hr(c, token);
    await lockPerson(c, d.user_id);
    const policy = await readHrPolicy(c);
    if (d.shift_id && !policy.shifts.some((s) => s.id === d.shift_id)) throw new Error('hr-policy-invalid');
    try {
      if (d.structure_id) { const [s] = await c.execute('SELECT id FROM hostinger_salary_structures WHERE id = ?', [d.structure_id]); if (!s.length) throw new Error('record-not-found'); }
      await c.execute('INSERT INTO hostinger_employee_pay (user_id,structure_id,monthly_gross,shift_id,updated_by) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE structure_id=VALUES(structure_id),monthly_gross=VALUES(monthly_gross),shift_id=VALUES(shift_id),updated_by=VALUES(updated_by)', [d.user_id, d.structure_id, d.monthly_gross, d.shift_id, a.id]);
    } catch (error) { return needTable(error); }
    // The amount itself is not written to the audit log, only that it changed.
    await audit(c, a, 'employee_pay', d.user_id, 'Pay set-up', 'update', { structureId: d.structure_id, shiftId: d.shift_id, grossChanged: true });
    return { ok: true };
  });
}

// ---------- Payroll ----------
async function payrollRows(c, m, only = null) {
  const policy = await readHrPolicy(c), end = monthEnd(m), last = new Date(Date.parse(`${end}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  const [people] = await c.execute(`SELECT p.id,p.full_name,p.email,p.employee_code,p.joined_on,COALESCE(d.title,p.designation,'') designation FROM profiles p LEFT JOIN designations d ON d.id=p.designation_id WHERE p.is_active = 1 AND EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=p.id AND r.role <> 'customer' AND r.role <> 'vendor')${only ? ` AND p.id IN (${marks(only.length)})` : ''} ORDER BY p.full_name LIMIT 1000`, only ?? []);
  const pay = new Map((await quiet(c, 'SELECT user_id,structure_id,monthly_gross,shift_id FROM hostinger_employee_pay')).map((r) => [r.user_id, r]));
  const structures = new Map((await quiet(c, 'SELECT id,name,details_json FROM hostinger_salary_structures')).map((r) => [r.id, structureOut(r)]));
  const [att] = await c.execute('SELECT user_id,work_date,status,check_in,approved_at FROM attendance WHERE work_date >= ? AND work_date < ?', [m, end]);
  const [leaves] = await c.execute("SELECT user_id,leave_type,start_date,end_date FROM leave_requests WHERE status = 'approved' AND end_date >= ? AND start_date <= ?", [m, last]);
  const [slips] = await c.execute('SELECT id,user_id,status FROM salary_slips WHERE period_month = ?', [m]);
  const holidays = await holidaySet(c, m, last);
  return people.map((p) => {
    const set = pay.get(p.id), structure = set?.structure_id ? structures.get(set.structure_id) ?? null : null;
    const mine = att.filter((r) => r.user_id === p.id);
    const joined = /^\d{4}-\d{2}-\d{2}/.test(String(p.joined_on ?? '')) ? String(p.joined_on).slice(0, 10) : null;
    const days = payrollMonth({ month: m, policy, shift: shiftFor(policy, set?.shift_id), attendance: mine.filter((r) => r.approved_at).map((r) => ({ work_date: day(r.work_date), status: r.status, check_in: r.check_in })), leaves: leaves.filter((l) => l.user_id === p.id).map((l) => ({ leave_type: l.leave_type, start_date: day(l.start_date), end_date: day(l.end_date) })), holidays, joinedOn: joined });
    const gross = Number(set?.monthly_gross ?? 0), slip = slips.find((s) => s.user_id === p.id) ?? null;
    return {
      userId: p.id, name: p.full_name || p.email, employeeCode: p.employee_code ?? '', designation: p.designation,
      structureId: structure?.id ?? null, structureName: structure?.name ?? null, monthlyGross: gross, days,
      unapprovedDays: mine.filter((r) => !r.approved_at).length,
      pay: structure && gross > 0 ? payslipFromStructure(structure, gross, days.paidDays, days.daysInMonth) : null,
      slip: slip ? { id: slip.id, status: slip.status } : null,
    };
  });
}
/** HR: what each employee's month comes to, before anything is saved. */
export async function payrollPreview(pool, token, input) {
  const { month: m } = z.object({ month }).strict().parse(input);
  const a = await hr(pool, token);
  return { month: m, canFinalise: isHrHead(a), policy: await readHrPolicy(pool), rows: await payrollRows(pool, m) };
}
/** HR: saves the worked-out month as draft salary slips for the chosen employees. A slip that is already finalised or
 * paid is never rewritten, and an employee without a salary structure and monthly gross is skipped with the reason. */
export async function runPayroll(pool, token, input) {
  const d = z.object({ month, userIds: z.array(uuid).min(1).max(500) }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await hr(c, token);
    const rows = await payrollRows(c, d.month, [...new Set(d.userIds)]);
    const saved = [], skipped = [];
    for (const row of rows) {
      if (!row.pay) { skipped.push({ userId: row.userId, name: row.name, reason: 'Set a salary structure and monthly gross first.' }); continue; }
      if (row.slip && row.slip.status !== 'draft') { skipped.push({ userId: row.userId, name: row.name, reason: `The slip is already ${row.slip.status}.` }); continue; }
      await lockPerson(c, row.userId);
      const [locked] = await c.execute('SELECT id,status FROM salary_slips WHERE user_id=? AND period_month=? FOR UPDATE', [row.userId, d.month]);
      if ((locked[0]?.id ?? null) !== (row.slip?.id ?? null) || (locked.length && locked[0].status !== 'draft')) {
        skipped.push({ userId: row.userId, name: row.name, reason: 'Slip changed during calculation. Refresh payroll.' });
        continue;
      }
      const id = row.slip?.id ?? randomUUID();
      const earn = (name) => row.pay.earningRows.filter((r) => name.includes(r.label.toUpperCase())).reduce((s, r) => s + Math.round(r.amount * 100), 0) / 100;
      const basic = earn(['BASIC']), hra = earn(['HRA', 'HOUSE RENT ALLOWANCE']);
      const values = [basic, hra, Math.round((row.pay.gross - basic - hra) * 100) / 100, row.pay.deductions, row.days.paidDays, `Payroll from approved attendance (${row.structureName}).`];
      if (row.slip) await c.execute("UPDATE salary_slips SET basic=?,hra=?,allowances=?,deductions=?,days_paid=?,notes=?,status='draft',updated_at=UTC_TIMESTAMP(6) WHERE id = ?", [...values, id]);
      else await c.execute("INSERT INTO salary_slips (basic,hra,allowances,deductions,days_paid,notes,status,id,user_id,period_month,created_by) VALUES (?,?,?,?,?,?,'draft',?,?,?,?)", [...values, id, row.userId, d.month, a.id]);
      const details = { payment_method: 'bank', employee_code: row.employeeCode, employee_name: row.name, fields: [{ label: 'Days in month', value: String(row.days.daysInMonth) }, { label: 'Paid days', value: String(row.days.paidDays) }, { label: 'Loss of pay days', value: String(row.days.lossOfPayDays) }, { label: 'Late arrivals', value: String(row.days.lates) }], earnings: row.pay.earningRows, deductions: row.pay.deductionRows };
      await c.execute('INSERT INTO hostinger_salary_details (slip_id,details_json) VALUES (?,?) ON DUPLICATE KEY UPDATE details_json=VALUES(details_json)', [id, JSON.stringify(details)]);
      saved.push(row.userId);
    }
    await audit(c, a, 'payroll', a.id, d.month, 'run', { saved: saved.length, skipped: skipped.length });
    return { saved, skipped };
  });
}
/** The review before a month is closed: only the HR Head or Super Admin finalises draft slips. */
export async function finaliseSalarySlips(pool, token, input) {
  const d = z.object({ ids: z.array(uuid).min(1).max(500) }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!isHrHead(a)) throw new Error('payroll-review-required');
    const ids = [...new Set(d.ids)];
    const [r] = await c.execute(`UPDATE salary_slips SET status='finalised',updated_at=UTC_TIMESTAMP(6) WHERE status='draft' AND id IN (${marks(ids.length)})`, ids);
    await audit(c, a, 'payroll', a.id, 'Salary slips finalised', 'finalise', { slips: r.affectedRows });
    return { finalised: r.affectedRows };
  });
}
export { DEFAULT_POLICY };
