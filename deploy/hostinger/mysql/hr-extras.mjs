import { assertOpenPeriod } from './payroll-lock.mjs';
import { uuid, date, text, optText, iso, day, num, isSuper, isHr, isFinanceMember, isFinanceLead, marks, staff, downlineOf, visibleFilter, notifyUsers, usersWithRoles, lockPerson } from './hr-shared.mjs';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withTransaction } from './transaction.mjs';

export async function listHolidays(pool, token) {
  await staff(pool, token);
  const [rows] = await pool.execute('SELECT id,holiday_date,title,description FROM holidays ORDER BY holiday_date');
  return rows.map((r) => ({ id: r.id, holiday_date: day(r.holiday_date), title: r.title, description: r.description }));
}
export async function saveHoliday(pool, token, input) {
  const d = z.object({ id: uuid.optional(), holiday_date: date, title: text(300).min(1), description: optText(2000) }).strict().parse(input);
  const a = await staff(pool, token);
  if (!isHr(a)) throw new Error('permission-denied');
  return withTransaction(pool, async (c) => {
    await assertOpenPeriod(c, null, d.holiday_date);
    if (d.id) await checkHoliday(c, d.id);
    try {
    if (d.id) await c.execute('UPDATE holidays SET holiday_date = ?, title = ?, description = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [d.holiday_date, d.title, d.description, d.id]);
    else await c.execute('INSERT INTO holidays (id,holiday_date,title,description,created_by) VALUES (?,?,?,?,?)', [randomUUID(), d.holiday_date, d.title, d.description, a.id]);
  } catch (e) { if (e?.code === 'ER_DUP_ENTRY') throw new Error('holiday-date-taken', { cause: e }); throw e; }
    return { ok: true };
  });
}
async function checkHoliday(c, id) {
  const [rows] = await c.execute('SELECT holiday_date FROM holidays WHERE id = ? FOR UPDATE', [id]);
  if (!rows.length) throw new Error('record-not-found');
  await assertOpenPeriod(c, null, day(rows[0].holiday_date));
}
export async function deleteHoliday(pool, token, input) {
  const { id } = z.object({ id: uuid }).strict().parse(input);
  const a = await staff(pool, token);
  if (!isHr(a)) throw new Error('permission-denied');
  await withTransaction(pool, async (c) => {
    await checkHoliday(c, id);
    await c.execute('DELETE FROM holidays WHERE id = ?', [id]);
  });
  return { ok: true };
}
export async function listWorkLogs(pool, token, input) {
  const { userId } = z.object({ userId: uuid.optional() }).strict().parse(input ?? {});
  const a = await staff(pool, token);
  const f = await visibleFilter(pool, a, 'user_id');
  const [rows] = await pool.execute(`SELECT id,user_id,project_id,log_date,hours,summary,created_at FROM work_logs WHERE ${f.sql}${userId ? ' AND user_id = ?' : ''} ORDER BY log_date DESC, created_at DESC LIMIT 1000`, [...f.params, ...(userId ? [userId] : [])]);
  return rows.map((r) => ({ id: r.id, user_id: r.user_id, project_id: r.project_id, log_date: day(r.log_date), hours: num(r.hours), summary: r.summary, created_at: iso(r.created_at) }));
}
export async function saveWorkLog(pool, token, input) {
  const d = z.object({ log_date: date, project_id: uuid.nullable().default(null), hours: z.number().min(0).max(24).nullable().default(null), summary: text(4000).min(1) }).strict().parse(input);
  const a = await staff(pool, token);
  await pool.execute('INSERT INTO work_logs (id,user_id,project_id,log_date,hours,summary) VALUES (?,?,?,?,?,?)', [randomUUID(), a.id, d.project_id, d.log_date, d.hours, d.summary]);
  return { ok: true };
}
export async function deleteWorkLog(pool, token, input) {
  const { id } = z.object({ id: uuid }).strict().parse(input);
  const a = await staff(pool, token);
  await pool.execute('DELETE FROM work_logs WHERE id = ? AND user_id = ?', [id, a.id]);
  return { ok: true };
}

// ---------- Refunds ----------
export async function manageableProjectFilter(c, a) {
  if (isSuper(a)) return { sql: '1=1', params: [] };
  const [people] = await c.execute('SELECT id, manager_id FROM profiles');
  const mine = [a.id, ...downlineOf(people, a.id)];
  const m = marks(mine.length);
  return { sql: `(p.owner_id IN (${m}) OR EXISTS(SELECT 1 FROM departments d WHERE d.id = p.department_id AND d.head_id = ?) OR EXISTS(SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id IN (${m})))`, params: [...mine, a.id, ...mine] };
}
export const refundShape = (r) => ({ id: r.id, project_id: r.project_id, payment_request_id: r.payment_request_id, amount: num(r.amount), reason: r.reason, status: r.status, requested_by: r.requested_by, decided_by: r.decided_by, decided_at: iso(r.decided_at), decision_note: r.decision_note, processed_at: iso(r.processed_at), reference: r.reference, created_at: iso(r.created_at) });
export async function listRefundRequests(pool, token) {
  const a = await staff(pool, token);
  if (isSuper(a) || isFinanceMember(a)) {
    const [rows] = await pool.execute('SELECT * FROM refund_requests ORDER BY created_at DESC LIMIT 1000');
    return rows.map(refundShape);
  }
  const f = await manageableProjectFilter(pool, a);
  const [rows] = await pool.execute(`SELECT r.* FROM refund_requests r LEFT JOIN projects p ON p.id = r.project_id WHERE r.requested_by = ? OR (p.id IS NOT NULL AND ${f.sql}) ORDER BY r.created_at DESC LIMIT 1000`, [a.id, ...f.params]);
  return rows.map(refundShape);
}
export async function createRefundRequest(pool, token, input) {
  const d = z.object({ project_id: uuid.nullable().default(null), payment_request_id: uuid.nullable().default(null), amount: z.number().positive().max(1e12), reason: optText(2000) }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!isSuper(a) && !isFinanceMember(a)) {
      if (!d.project_id) throw new Error('permission-denied');
      const f = await manageableProjectFilter(c, a);
      const [ok] = await c.execute(`SELECT p.id FROM projects p WHERE p.id = ? AND ${f.sql}`, [d.project_id, ...f.params]);
      if (!ok[0]) throw new Error('permission-denied');
    }
    if (d.project_id) {
      const [p] = await c.execute('SELECT id FROM projects WHERE id = ?', [d.project_id]);
      if (!p[0]) throw new Error('project-not-found');
    }
    const id = randomUUID();
    await c.execute("INSERT INTO refund_requests (id,project_id,payment_request_id,amount,reason,status,requested_by) VALUES (?,?,?,?,?,'pending',?)", [id, d.project_id, d.payment_request_id, d.amount, d.reason, a.id]);
    await notifyUsers(c, (await usersWithRoles(c, ['super_admin', 'finance_head'])).filter((x) => x !== a.id), 'Refund request raised', `A refund of ₹${d.amount} was requested.${d.reason ? ` Reason: ${d.reason}` : ''}`, '/payments');
    return { id };
  });
}
export async function decideRefundRequest(pool, token, input) {
  const d = z.object({ id: uuid, status: z.enum(['approved', 'rejected', 'processed']), note: optText(2000), reference: optText(200) }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!isFinanceLead(a)) throw new Error('permission-denied');
    const [rows] = await c.execute('SELECT status, requested_by, amount FROM refund_requests WHERE id = ? FOR UPDATE', [d.id]);
    const r = rows[0];
    if (!r) throw new Error('record-not-found');
    const allowed = { pending: ['approved', 'rejected'], approved: ['processed', 'rejected'] }[r.status] ?? [];
    if (!allowed.includes(d.status)) throw new Error('refund-state-refused');
    await c.execute('UPDATE refund_requests SET status = ?, decision_note = ?, reference = ?, decided_by = ?, decided_at = UTC_TIMESTAMP(6), processed_at = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [d.status, d.note, d.reference, a.id, d.status === 'processed' ? new Date().toISOString().slice(0, 23).replace('T', ' ') : null, d.id]);
    await notifyUsers(c, [r.requested_by].filter((x) => x !== a.id), `Refund request ${d.status}`, `Refund of ₹${num(r.amount)} was ${d.status}.${d.note ? ` Note: ${d.note}` : ''}`, '/payments');
    return { ok: true };
  });
}

// ---------- Employee documents (private, HR managed) ----------
export const DOC_MIME = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
export async function listEmployeeDocuments(pool, token, input) {
  const { userId } = z.object({ userId: uuid.optional() }).strict().parse(input ?? {});
  const a = await staff(pool, token);
  const target = isHr(a) ? userId : a.id;
  if (!isHr(a) && userId && userId !== a.id) throw new Error('permission-denied');
  const [rows] = await pool.execute(`SELECT id,user_id,title,doc_type,storage_path,file_name,size_bytes,created_at FROM employee_documents${target ? ' WHERE user_id = ?' : ''} ORDER BY created_at DESC LIMIT 1000`, target ? [target] : []);
  return rows.map((r) => ({ id: r.id, user_id: r.user_id, title: r.title, doc_type: r.doc_type, storage_path: r.id, file_name: r.file_name, size_bytes: num(r.size_bytes), created_at: iso(r.created_at) }));
}
export async function uploadEmployeeDocument(pool, token, input) {
  const d = z.object({ user_id: uuid, title: text(300).min(1), doc_type: z.enum(['id_proof', 'pan', 'aadhaar', 'offer_letter', 'education', 'other']), fileName: text(200).min(1), mime: z.string().max(120), data: z.string().max(14000000) }).strict().parse(input);
  const bytes = Buffer.from(d.data, 'base64');
  if (!DOC_MIME.has(d.mime) || !bytes.length || bytes.length > 10 * 1024 * 1024) throw new Error('document-file-invalid');
  const sig = bytes.subarray(0, 4).toString('hex');
  const okSig = d.mime === 'application/pdf' ? sig === '25504446' : d.mime === 'image/png' ? sig === '89504e47' : d.mime === 'image/jpeg' ? sig.startsWith('ffd8ff') : bytes.subarray(8, 12).toString() === 'WEBP';
  if (!okSig) throw new Error('document-file-invalid');
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!isHr(a)) throw new Error('permission-denied');
    await lockPerson(c, d.user_id);
    const id = randomUUID();
    await c.execute('INSERT INTO employee_documents (id,user_id,title,doc_type,storage_path,file_name,content_type,size_bytes,uploaded_by) VALUES (?,?,?,?,?,?,?,?,?)', [id, d.user_id, d.title, d.doc_type, `hostinger/${id}`, d.fileName.replace(/[\r\n"]/g, '_'), d.mime, bytes.length, a.id]);
    await c.execute('INSERT INTO hostinger_employee_document_files (document_id,mime,bytes) VALUES (?,?,?)', [id, d.mime, bytes]);
    return { id };
  });
}
export async function employeeDocumentFile(pool, token, input) {
  const { id } = z.object({ id: uuid }).strict().parse(input);
  const a = await staff(pool, token);
  const [rows] = await pool.execute('SELECT d.user_id, d.file_name, f.mime, f.bytes FROM employee_documents d JOIN hostinger_employee_document_files f ON f.document_id = d.id WHERE d.id = ?', [id]);
  const r = rows[0];
  if (!r || (!isHr(a) && r.user_id !== a.id)) throw new Error('record-not-found');
  return { name: r.file_name, mime: r.mime, data: Buffer.from(r.bytes).toString('base64') };
}
export async function deleteEmployeeDocument(pool, token, input) {
  const { id } = z.object({ id: uuid }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await staff(c, token);
    if (!isHr(a)) throw new Error('permission-denied');
    await c.execute('DELETE FROM hostinger_employee_document_files WHERE document_id = ?', [id]);
    await c.execute('DELETE FROM employee_documents WHERE id = ?', [id]);
    return { ok: true };
  });
}

// ---------- In-app notifications ----------
export async function listNotifications(pool, token) {
  const a = await staff(pool, token);
  const [rows] = await pool.execute('SELECT id,title,body,link,is_read,created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 30', [a.id]);
  return rows.map((r) => ({ id: r.id, title: r.title, body: r.body, link: r.link, is_read: Boolean(r.is_read), created_at: iso(r.created_at) }));
}
export async function markNotificationsRead(pool, token, input) {
  const { id } = z.object({ id: uuid.optional() }).strict().parse(input ?? {});
  const a = await staff(pool, token);
  await pool.execute(`UPDATE notifications SET is_read = 1 WHERE user_id = ?${id ? ' AND id = ?' : ''}`, id ? [a.id, id] : [a.id]);
  return { ok: true };
}
