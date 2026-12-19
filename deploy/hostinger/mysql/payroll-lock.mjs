// All checks use the writer's transaction. Date bounds include both ends of a leave.
export async function assertOpenPeriod(c, userId, start, end = start) {
  const first = String(start).slice(0, 7) + '-01', last = String(end).slice(0, 7) + '-01';
  const [rows] = await c.execute("SELECT id FROM salary_slips WHERE period_month BETWEEN ? AND ? AND status IN ('finalised','paid')" + (userId ? ' AND user_id = ?' : '') + ' LIMIT 1 FOR UPDATE', userId ? [first, last, userId] : [first, last]);
  if (rows.length) throw new Error('payroll-closed');
}
export async function assertAttendanceEditable(c, userId, date) {
  await assertOpenPeriod(c, userId, date);
  const [approved] = await c.execute("SELECT id FROM leave_requests WHERE user_id=? AND status='approved' AND start_date<=? AND end_date>=? LIMIT 1 FOR UPDATE", [userId, date, date]);
  if (approved.length) throw new Error('leave-day-protected');
}
