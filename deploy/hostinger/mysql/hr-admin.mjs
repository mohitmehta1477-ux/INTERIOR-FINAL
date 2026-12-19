/** Node-only: Super Admin data management for HRMS. Removes wrong, demo or test HR records in bulk: attendance, leave,
 * holidays, reviews, salary slips, attendance corrections, employee documents and offer letters. Employees, departments,
 * designations, salary structures and policy are never removed here. Every record is checked for what depends on it
 * (closed payroll, an approved leave), goes in its own transaction with the rows that hang off it, and is written to the audit log. */
import {archive} from './studio-bin.mjs';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withTransaction } from './transaction.mjs';
import { day, isSuper, monthEnd, staff, uuid } from './hr-shared.mjs';
import { assertOpenPeriod } from './payroll-lock.mjs';
import { syncLeaveAttendance } from './hr-payroll.mjs';

export const HR_ADMIN_KINDS = ['attendance', 'leaves', 'holidays', 'reviews', 'salary_slips', 'corrections', 'documents', 'offers'];
const kind = z.enum(HR_ADMIN_KINDS);
const MAX = 200;
const word = (value) => String(value ?? '').replaceAll('_', ' ');
const monthOf = (value) => (day(value) ?? '').slice(0, 7);

/** table, columns, the column a month is matched on, how it is matched, and whether the record belongs to an employee. */
const READ = {
  attendance: ['attendance', 'r.id,r.user_id,r.work_date,r.status', 'r.work_date', 'date', true],
  leaves: ['leave_requests', 'r.id,r.user_id,r.start_date,r.end_date,r.leave_type,r.status', 'r.start_date', 'date', true],
  holidays: ['holidays', 'r.id,r.holiday_date,r.title', 'r.holiday_date', 'date', false],
  reviews: ['performance_reviews', 'r.id,r.user_id,r.period_month,r.rating', 'r.period_month', 'period', true],
  salary_slips: ['salary_slips', 'r.id,r.user_id,r.period_month,r.status', 'r.period_month', 'period', true],
  corrections: ['hostinger_attendance_corrections', 'r.id,r.user_id,r.work_date,r.requested_status,r.status', 'r.work_date', 'date', true],
  documents: ['employee_documents', 'r.id,r.user_id,r.title,r.doc_type,r.file_name,r.created_at', 'r.created_at', 'date', true],
  offers: ['offer_letters', 'r.id,r.candidate_name,r.designation_title,r.status,r.created_at', 'r.created_at', 'date', false],
};
const who = (r) => r.full_name || 'Former employee';
const TEXT = {
  attendance: (r) => [`${who(r)} · ${day(r.work_date)}`, word(r.status)],
  leaves: (r) => [`${who(r)} · ${day(r.start_date)} to ${day(r.end_date)}`, `${word(r.leave_type)} leave · ${word(r.status)}`],
  holidays: (r) => [`${r.title} · ${day(r.holiday_date)}`, 'Holiday'],
  reviews: (r) => [`${who(r)} · ${monthOf(r.period_month)}`, `Review · rating ${Number(r.rating)}`],
  salary_slips: (r) => [`${who(r)} · ${monthOf(r.period_month)}`, `Salary slip · ${word(r.status)}`],
  corrections: (r) => [`${who(r)} · ${day(r.work_date)}`, `Correction to ${word(r.requested_status)} · ${word(r.status)}`],
  documents: (r) => [`${who(r)} · ${r.title}`, `${word(r.doc_type)} · ${r.file_name}`],
  offers: (r) => [`${r.candidate_name} · ${r.designation_title ?? 'Offer letter'}`, `Offer · ${word(r.status)}`],
};
export const HR_BLOCK_TEXT = {
  'payroll-closed': 'A finalised or paid salary slip covers this month. Reopen that slip as a draft first.',
  'leave-approved': 'This day belongs to an approved leave. Remove the leave instead.',
  'slip-closed': 'This slip is finalised or paid. Reopen it as a draft first.',
  'record-not-found': 'Already removed.',
};

/** Every month from the first day's to the last day's, as 'YYYY-MM'. */
function monthsBetween(from, to) {
  const months = [];
  for (let m = `${String(from).slice(0, 7)}-01`; m.slice(0, 7) <= String(to).slice(0, 7) && months.length < 36; m = monthEnd(m)) months.push(m.slice(0, 7));
  return months;
}

/** Why a record must stay, or null. `closed` holds 'employee|YYYY-MM' of every finalised or paid slip, `closedMonths` those
 * months, `leaves` every approved leave. */
export function hrDeleteBlock(name, r, { closed, closedMonths, leaves }) {
  if (name === 'attendance') {
    const date = day(r.work_date);
    if (closed.has(`${r.user_id}|${date.slice(0, 7)}`)) return 'payroll-closed';
    return r.status === 'leave' && leaves.some((l) => l.user_id === r.user_id && l.from <= date && date <= l.to) ? 'leave-approved' : null;
  }
  if (name === 'leaves') return r.status === 'approved' && monthsBetween(day(r.start_date), day(r.end_date)).some((m) => closed.has(`${r.user_id}|${m}`)) ? 'payroll-closed' : null;
  if (name === 'holidays') return closedMonths.has(monthOf(r.holiday_date)) ? 'payroll-closed' : null;
  if (name === 'salary_slips') return r.status !== 'draft' ? 'slip-closed' : null;
  return null;
}

async function superAdmin(c, token) {
  const a = await staff(c, token);
  if (!isSuper(a)) throw new Error('permission-denied');
  return a;
}
async function dependencies(c) {
  const [slips] = await c.execute("SELECT user_id,period_month FROM salary_slips WHERE status <> 'draft'");
  const [leaves] = await c.execute("SELECT user_id,start_date,end_date FROM leave_requests WHERE status = 'approved'");
  return { closed: new Set(slips.map((s) => `${s.user_id}|${monthOf(s.period_month)}`)), closedMonths: new Set(slips.map((s) => monthOf(s.period_month))), leaves: leaves.map((l) => ({ user_id: l.user_id, from: day(l.start_date), to: day(l.end_date) })) };
}
async function read(c, name, where, values, tail = '') {
  const [table, columns, , , person] = READ[name];
  try {
    const [rows] = await c.execute(`SELECT ${columns}${person ? ',p.full_name' : ''} FROM ${table} r${person ? ' LEFT JOIN profiles p ON p.id = r.user_id' : ''} WHERE ${where}${tail}`, values);
    return rows;
  } catch (error) { if (error?.code === 'ER_NO_SUCH_TABLE') return []; throw error; }
}

/** What the Super Admin can pick for removal, newest first, with what holds each record back.
 * input: { kind, month?: 'YYYY-MM' }. Attendance always needs a month. */
export async function hrAdminData(pool, token, input) {
  const d = z.object({ kind, month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional() }).strict().parse(input);
  await superAdmin(pool, token);
  const [, , column, match] = READ[d.kind];
  const month = d.month ?? (d.kind === 'attendance' ? new Date(Date.now() + 330 * 60000).toISOString().slice(0, 7) : null);
  const first = month ? `${month}-01` : null;
  const rows = await read(pool, d.kind, !first ? '1=1' : match === 'period' ? `${column} = ?` : `${column} >= ? AND ${column} < ?`, !first ? [] : match === 'period' ? [first] : [first, monthEnd(first)], ` ORDER BY ${column} DESC LIMIT 1000`);
  const deps = await dependencies(pool);
  return { kind: d.kind, month, records: rows.map((r) => { const [title, detail] = TEXT[d.kind](r); const block = hrDeleteBlock(d.kind, r, deps); return { id: r.id, title, detail, block, blockText: block ? HR_BLOCK_TEXT[block] : null }; }) };
}

async function removeRecord(c, a, name, id) {
  const r = (await read(c, name, 'r.id = ?', [id], ' FOR UPDATE'))[0];
  if (!r) return { block: 'record-not-found', title: '' };
  const [title, detail] = TEXT[name](r);
  // Recheck under locks, even when the preview or session read used an older snapshot.
  if (['attendance','holidays','leaves'].includes(name) && (name !== 'leaves' || r.status === 'approved')) {
    const date = day(r.work_date ?? r.holiday_date ?? r.start_date);
    try { await assertOpenPeriod(c, r.user_id ?? null, date, day(r.end_date) ?? date); }
    catch (error) { if (error?.message === 'payroll-closed') return { block: 'payroll-closed', title }; throw error; }
  }
  const block = hrDeleteBlock(name, r, await dependencies(c));
  if (block) return { block, title };
  // An approved leave takes the leave marks it wrote into attendance with it.
  if (name === 'leaves' && r.status === 'approved') await syncLeaveAttendance(c, r, a.id, false);
  if (name === 'salary_slips') {
    await c.execute('DELETE FROM hostinger_salary_details WHERE slip_id = ?', [id]);
    await c.execute("DELETE FROM hostinger_hr_shares WHERE kind='salary' AND record_id = ?", [id]);
  }
  if(['reviews','offers','documents'].includes(name))await archive(c,name,title,id);
  if (name === 'offers') await c.execute("DELETE FROM hostinger_hr_shares WHERE kind='offer' AND record_id = ?", [id]);
  if (name === 'documents') await c.execute('DELETE FROM hostinger_employee_document_files WHERE document_id = ?', [id]);
  await c.execute(`DELETE FROM ${READ[name][0]} WHERE id = ?`, [id]);
  await c.execute('INSERT INTO audit_logs (id, actor_id, entity_type, entity_id, entity_label, action, field_name, new_value) VALUES (?,?,?,?,?,?,?,?)', [randomUUID(), a.id, `hr_${name}`, id, title, 'delete', 'removed', JSON.stringify({ detail, employeeId: r.user_id ?? null })]);
  return { block: null, title };
}

/** Super Admin: remove the chosen records of one kind. Each record is all-or-nothing; one that is held back is reported
 * with its reason and the others still go. input: { kind, ids, confirm: 'DELETE' }. */
export async function deleteHrRecords(pool, token, input) {
  const d = z.object({ kind, ids: z.array(uuid).min(1).max(MAX).transform((list) => [...new Set(list)]), confirm: z.literal('DELETE') }).strict().parse(input);
  await superAdmin(pool, token);
  const deleted = [], refused = [];
  for (const id of d.ids) {
    const done = await withTransaction(pool, async (c) => removeRecord(c, await superAdmin(c, token), d.kind, id));
    if (done.block) refused.push({ id, title: done.title, reason: done.block, text: HR_BLOCK_TEXT[done.block] });
    else deleted.push(id);
  }
  return { deleted, refused };
}
