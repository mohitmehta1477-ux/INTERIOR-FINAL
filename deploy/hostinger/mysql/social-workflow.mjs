/** Node-only: the working details of social tasks — video shoots, steps, time tracking, deadline requests,
 * repeating briefs and employee targets. Every action re-checks the session, the team and the person's part in the task. */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withTransaction } from './transaction.mjs';
import { nextRecurringRun, periodStart, subtaskOpen } from './social-rules.mjs';
import { socialAttachment, socialBriefShape, socialEvent, socialFileBytes, socialIso, socialNotify, socialPermissions, socialScope, socialMarks, socialSqlDate, socialTask, socialTeamMember, socialTracks } from './social.mjs';

const uuid = z.string().uuid();
const date = z.string().datetime({ offset: true });
const period = z.enum(['daily', 'weekly', 'monthly']);
const CLOSED = ['approved', 'scheduled', 'published', 'completed'];
const refuse = (code = 'social-transition-refused') => { throw new Error(code); };

/** Everything the task window shows beyond the brief: shoot, steps, tracked time and deadline requests. */
export async function socialExtras(pool, token, input) {
  const { id } = z.object({ id: uuid }).strict().parse(input);
  const a = await socialScope(pool, token);
  const t = await socialTask(pool, a, id);
  const [extras] = await pool.execute('SELECT x.shoot_location,x.footage_url,x.footage_at,v.full_name videographer,b.id blocker_id,b.title blocker_title,b.status blocker_status FROM hostinger_social_task_extras x LEFT JOIN profiles v ON v.id=x.videographer_id LEFT JOIN hostinger_social_tasks b ON b.id=x.blocked_by WHERE x.task_id = ?', [t.id]);
  const x = extras[0] ?? {};
  const [subtasks] = await pool.execute('SELECT id,title,position,after_previous,done_at FROM hostinger_social_subtasks WHERE task_id = ? ORDER BY position LIMIT 100', [t.id]);
  const [entries] = await pool.execute('SELECT e.id,e.started_at,e.ended_at,TIMESTAMPDIFF(SECOND,e.started_at,COALESCE(e.ended_at,UTC_TIMESTAMP(6))) seconds FROM hostinger_social_time_entries e WHERE e.task_id = ? ORDER BY e.started_at LIMIT 200', [t.id]);
  const [requests] = await pool.execute('SELECT r.id,r.requested_deadline,r.reason,r.status,r.decision_note,r.created_at,r.decided_at,p.full_name requested_by,d.full_name decided_by FROM hostinger_social_deadline_requests r LEFT JOIN profiles p ON p.id=r.requested_by LEFT JOIN profiles d ON d.id=r.decided_by WHERE r.task_id = ? ORDER BY r.created_at DESC LIMIT 50', [t.id]);
  const perms = socialPermissions(a, t);
  return {
    shoot: t.needs_shoot ? { status: t.shoot_status, location: x.shoot_location ?? null, footageUrl: x.footage_url ?? null, footageAt: socialIso(x.footage_at), videographer: x.videographer ?? null, mine: t.videographer_id === a.id } : null,
    blocker: x.blocker_id ? { id: x.blocker_id, title: x.blocker_title, status: x.blocker_status } : null,
    subtasks: subtasks.map((s) => ({ id: s.id, title: s.title, afterPrevious: Boolean(s.after_previous), done: Boolean(s.done_at), doneAt: socialIso(s.done_at), open: subtaskOpen(subtasks, s.id) })),
    time: { seconds: entries.reduce((sum, e) => sum + Number(e.seconds), 0), running: entries.some((e) => !e.ended_at), entries: entries.map((e) => ({ id: e.id, startedAt: socialIso(e.started_at), endedAt: socialIso(e.ended_at), seconds: Number(e.seconds) })) },
    deadlineRequests: requests.map((r) => ({ id: r.id, requestedDeadline: socialIso(r.requested_deadline), reason: r.reason, status: r.status, decisionNote: r.decision_note ?? null, createdAt: socialIso(r.created_at), decidedAt: socialIso(r.decided_at), requestedBy: r.requested_by ?? null, decidedBy: r.decided_by ?? null })),
    canManage: perms.manager,
    isAssignee: perms.employee,
  };
}

const recurringShape = { ...socialBriefShape, assigneeId: uuid, frequency: period, firstRun: date, durationHours: z.number().int().min(1).max(720) };
const work = z.discriminatedUnion('op', [
  z.object({ op: z.literal('shoot-start'), id: uuid }).strict(),
  z.object({ op: z.literal('shoot-done'), id: uuid, footageUrl: z.string().url().max(2000).optional(), note: z.string().trim().max(2000).default('') }).strict(),
  z.object({ op: z.literal('subtask-add'), id: uuid, title: z.string().trim().min(1).max(200), afterPrevious: z.boolean().default(false) }).strict(),
  z.object({ op: z.literal('subtask-remove'), id: uuid, subtaskId: uuid }).strict(),
  z.object({ op: z.literal('subtask-toggle'), id: uuid, subtaskId: uuid, done: z.boolean() }).strict(),
  z.object({ op: z.literal('pause'), id: uuid }).strict(),
  z.object({ op: z.literal('resume'), id: uuid }).strict(),
  z.object({ op: z.literal('request-deadline'), id: uuid, deadline: date, reason: z.string().trim().min(3).max(2000) }).strict(),
  z.object({ op: z.literal('decide-deadline'), id: uuid, requestId: uuid, approve: z.boolean(), note: z.string().trim().max(2000).default('') }).strict(),
  z.object({ op: z.literal('save-recurring'), ...recurringShape }).strict(),
  z.object({ op: z.literal('set-recurring'), recurringId: uuid, active: z.boolean() }).strict(),
  z.object({ op: z.literal('delete-recurring'), recurringId: uuid }).strict(),
  z.object({ op: z.literal('set-target'), userId: uuid, period, units: z.number().int().min(0).max(100000) }).strict(),
]);

async function shoot(c, a, t, d) {
  if (!t.needs_shoot || t.videographer_id !== a.id) refuse('permission-denied');
  if (d.op === 'shoot-start') {
    if (t.shoot_status !== 'pending') refuse();
    await c.execute("UPDATE hostinger_social_task_extras SET shoot_status='shooting' WHERE task_id = ?", [t.id]);
    await socialEvent(c, a, t.id, 'shoot_started', '');
    return;
  }
  if (!['pending', 'shooting'].includes(t.shoot_status)) refuse();
  if (d.footageUrl && new URL(d.footageUrl).protocol !== 'https:') refuse('social-footage-required');
  const [files] = await c.execute("SELECT m.file_id FROM hostinger_social_file_meta m JOIN hostinger_social_files f ON f.id=m.file_id WHERE f.task_id = ? AND m.kind='footage' LIMIT 1", [t.id]);
  // Raw footage is handed over as an uploaded file or as a link to where the large files are kept.
  if (!d.footageUrl && !files.length) refuse('social-footage-required');
  await c.execute("UPDATE hostinger_social_task_extras SET shoot_status='footage_uploaded',footage_url=?,footage_at=UTC_TIMESTAMP(6) WHERE task_id = ?", [d.footageUrl ?? null, t.id]);
  await socialEvent(c, a, t.id, 'footage_uploaded', [d.note, d.footageUrl].filter(Boolean).join('\n'));
  if (t.assignee_id !== a.id) await socialNotify(c, t.assignee_id, 'Raw footage is ready', t.title);
}

async function subtask(c, a, t, d) {
  const perms = socialPermissions(a, t);
  if (d.op === 'subtask-toggle') {
    if (!perms.employee || t.status !== 'in_progress') refuse();
    const [rows] = await c.execute('SELECT id,position,after_previous,done_at FROM hostinger_social_subtasks WHERE task_id = ? FOR UPDATE', [t.id]);
    if (!rows.some((s) => s.id === d.subtaskId)) refuse('permission-denied');
    if (d.done && !subtaskOpen(rows, d.subtaskId)) refuse('social-subtask-order');
    await c.execute('UPDATE hostinger_social_subtasks SET done_at=?,done_by=? WHERE id = ?', [d.done ? socialSqlDate(new Date().toISOString()) : null, d.done ? a.id : null, d.subtaskId]);
    return;
  }
  if (!perms.manager || CLOSED.includes(t.status)) refuse(perms.manager ? 'social-transition-refused' : 'permission-denied');
  if (d.op === 'subtask-remove') {
    const [gone] = await c.execute('DELETE FROM hostinger_social_subtasks WHERE id = ? AND task_id = ?', [d.subtaskId, t.id]);
    if (!gone.affectedRows) refuse('permission-denied');
    return;
  }
  const [last] = await c.execute('SELECT COUNT(*) n, COALESCE(MAX(position),-1) top FROM hostinger_social_subtasks WHERE task_id = ?', [t.id]);
  if (Number(last[0].n) >= 30) refuse('social-subtask-limit');
  await c.execute('INSERT INTO hostinger_social_subtasks (id,task_id,title,position,after_previous) VALUES (?,?,?,?,?)', [randomUUID(), t.id, d.title, Number(last[0].top) + 1, d.afterPrevious && Number(last[0].n) > 0 ? 1 : 0]);
  await socialEvent(c, a, t.id, 'step_added', d.title);
}

async function timer(c, a, t, d) {
  if (t.assignee_id !== a.id || t.status !== 'in_progress') refuse();
  const [open] = await c.execute('SELECT id FROM hostinger_social_time_entries WHERE task_id = ? AND ended_at IS NULL FOR UPDATE', [t.id]);
  if (d.op === 'pause') {
    if (!open.length) refuse();
    await c.execute('UPDATE hostinger_social_time_entries SET ended_at=UTC_TIMESTAMP(6) WHERE task_id = ? AND ended_at IS NULL', [t.id]);
  } else {
    if (open.length) refuse();
    await c.execute('INSERT INTO hostinger_social_time_entries (id,task_id,user_id,started_at) VALUES (?,?,?,UTC_TIMESTAMP(6))', [randomUUID(), t.id, a.id]);
  }
  await socialEvent(c, a, t.id, d.op === 'pause' ? 'paused' : 'resumed', '');
}

async function deadline(c, a, t, d) {
  if (d.op === 'request-deadline') {
    if ((t.assignee_id !== a.id && t.videographer_id !== a.id) || CLOSED.includes(t.status)) refuse();
    const current = new Date(socialIso(t.deadline));
    if (new Date(d.deadline) <= current || new Date(d.deadline) <= new Date()) refuse('social-dates-invalid');
    const [pending] = await c.execute("SELECT id FROM hostinger_social_deadline_requests WHERE task_id = ? AND status='pending' FOR UPDATE", [t.id]);
    if (pending.length) refuse('social-deadline-pending');
    await c.execute('INSERT INTO hostinger_social_deadline_requests (id,task_id,requested_by,requested_deadline,reason) VALUES (?,?,?,?,?)', [randomUUID(), t.id, a.id, socialSqlDate(d.deadline), d.reason]);
    await socialEvent(c, a, t.id, 'deadline_requested', d.reason);
    await socialNotify(c, t.manager_id, 'Deadline extension requested', t.title);
    return;
  }
  if (!socialPermissions(a, t).manager) refuse('permission-denied');
  const [rows] = await c.execute('SELECT id,requested_by,requested_deadline,status FROM hostinger_social_deadline_requests WHERE id = ? AND task_id = ? FOR UPDATE', [d.requestId, t.id]);
  const request = rows[0];
  if (!request || request.status !== 'pending') refuse();
  // The person who asked never decides their own request.
  if (request.requested_by === a.id) refuse('permission-denied');
  await c.execute('UPDATE hostinger_social_deadline_requests SET status=?,decided_by=?,decided_at=UTC_TIMESTAMP(6),decision_note=? WHERE id = ?', [d.approve ? 'approved' : 'rejected', a.id, d.note || null, request.id]);
  if (d.approve) await c.execute('UPDATE hostinger_social_tasks SET deadline=? WHERE id = ?', [socialSqlDate(socialIso(request.requested_deadline)), t.id]);
  await socialEvent(c, a, t.id, d.approve ? 'deadline_extended' : 'deadline_request_rejected', d.note);
  await socialNotify(c, request.requested_by, d.approve ? 'Deadline extended' : 'Deadline request declined', t.title);
}

async function planning(c, a, d) {
  if (!a.manager) refuse('permission-denied');
  if (d.op === 'save-recurring') {
    if (d.assigneeId === a.id) refuse('permission-denied');
    const p = await socialTeamMember(c, a, d.assigneeId);
    const id = randomUUID();
    await c.execute('INSERT INTO hostinger_social_recurring (id,department_id,manager_id,assignee_id,title,category,priority,instructions,target,frequency,duration_hours,next_run) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', [id, p.department_id, a.id, d.assigneeId, d.title, d.category, d.priority, d.instructions, d.target, d.frequency, d.durationHours, socialSqlDate(d.firstRun)]);
    return { id };
  }
  if (d.op === 'set-target') {
    await socialTeamMember(c, a, d.userId);
    if (d.units === 0) await c.execute('DELETE FROM hostinger_social_targets WHERE user_id = ? AND period = ?', [d.userId, d.period]);
    else await c.execute('INSERT INTO hostinger_social_targets (user_id,period,units,set_by) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE units=VALUES(units),set_by=VALUES(set_by),updated_at=UTC_TIMESTAMP(6)', [d.userId, d.period, d.units, a.id]);
    return { ok: true };
  }
  const [rows] = await c.execute('SELECT id,department_id,assignee_id FROM hostinger_social_recurring WHERE id = ? FOR UPDATE', [d.recurringId]);
  // A Manager switches or removes only the repeating briefs of people in their reporting line.
  if (!rows[0] || (!a.superAdmin && (rows[0].department_id !== a.departmentId || !socialTracks(a, rows[0].assignee_id)))) refuse('permission-denied');
  if (d.op === 'delete-recurring') await c.execute('DELETE FROM hostinger_social_recurring WHERE id = ?', [d.recurringId]);
  // Switching a repeating brief back on never creates the runs it missed while it was off.
  else await c.execute('UPDATE hostinger_social_recurring SET active=?, next_run=IF(? = 1 AND next_run < UTC_TIMESTAMP(6), UTC_TIMESTAMP(6), next_run) WHERE id = ?', [d.active ? 1 : 0, d.active ? 1 : 0, d.recurringId]);
  return { ok: true };
}

export async function socialWork(pool, token, input) {
  const d = work.parse(input);
  return withTransaction(pool, async (c) => {
    const a = await socialScope(c, token);
    if (['save-recurring', 'set-recurring', 'delete-recurring', 'set-target'].includes(d.op)) return planning(c, a, d);
    const t = await socialTask(c, a, d.id, true);
    if (d.op.startsWith('shoot-')) await shoot(c, a, t, d);
    else if (d.op.startsWith('subtask-')) await subtask(c, a, t, d);
    else if (d.op === 'pause' || d.op === 'resume') await timer(c, a, t, d);
    else await deadline(c, a, t, d);
    return { ok: true };
  });
}

/** Reference files a manager adds to the brief and raw footage a Videographer uploads. */
export async function socialUpload(pool, token, input) {
  const d = z.object({ id: uuid, kind: z.enum(['brief', 'footage']), file: socialAttachment }).strict().parse(input);
  const bytes = socialFileBytes(d.file);
  return withTransaction(pool, async (c) => {
    const a = await socialScope(c, token);
    const t = await socialTask(c, a, d.id, true);
    if (d.kind === 'brief') { if (!socialPermissions(a, t).manager) refuse('permission-denied'); if (t.status === 'completed') refuse(); }
    else {
      if (!t.needs_shoot || t.videographer_id !== a.id) refuse('permission-denied');
      if (!['pending', 'shooting'].includes(t.shoot_status)) refuse();
      if (t.shoot_status === 'pending') await c.execute("UPDATE hostinger_social_task_extras SET shoot_status='shooting' WHERE task_id = ?", [t.id]);
    }
    const [count] = await c.execute('SELECT COUNT(*) n FROM hostinger_social_files WHERE task_id = ?', [t.id]);
    if (Number(count[0].n) >= 60) refuse('social-file-limit');
    const id = randomUUID();
    await c.execute('INSERT INTO hostinger_social_files (id,task_id,name,mime,bytes) VALUES (?,?,?,?,?)', [id, t.id, d.file.name, d.file.mime, bytes]);
    await c.execute('INSERT INTO hostinger_social_file_meta (file_id,kind,uploaded_by) VALUES (?,?,?)', [id, d.kind, a.id]);
    await socialEvent(c, a, t.id, d.kind === 'brief' ? 'reference_added' : 'footage_file_added', d.file.name);
    return { id };
  });
}

/** Units of approved work per person since the start of the current day, week and month (India time).
 * Work counts when it is approved, never when it is only submitted. */
async function achieved(pool, userIds, now) {
  const result = new Map();
  if (!userIds.length) return result;
  for (const p of ['daily', 'weekly', 'monthly']) {
    const [rows] = await pool.query('SELECT assignee_id, COALESCE(SUM(delivered),0) units FROM hostinger_social_tasks WHERE assignee_id IN (?) AND approved_at >= ? GROUP BY assignee_id', [userIds, socialSqlDate(periodStart(now, p).toISOString())]);
    for (const row of rows) result.set(`${row.assignee_id}:${p}`, Number(row.units));
  }
  return result;
}

/** Repeating briefs and employee targets: the whole department for the Head, their reporting line for a Manager,
 * their own targets for everyone else. */
export async function socialPlanning(pool, token, now = new Date()) {
  const a = await socialScope(pool, token);
  const whole = a.superAdmin ? { where: '1=1', values: [] } : { where: 'department_id = ?', values: [a.departmentId] };
  const line = a.manager && !a.head ? [...a.reports] : [];
  const recurringWhere = a.head ? `r.${whole.where}` : `r.department_id = ? AND r.assignee_id IN (${socialMarks(line)})`;
  const [recurring] = a.manager
    ? await pool.execute(`SELECT r.id,r.title,r.category,r.priority,r.instructions,r.target,r.frequency,r.duration_hours,r.next_run,r.active,p.full_name assignee FROM hostinger_social_recurring r LEFT JOIN profiles p ON p.id=r.assignee_id WHERE ${a.superAdmin ? '1=1' : recurringWhere} ORDER BY r.created_at DESC LIMIT 200`, a.head ? whole.values : [a.departmentId, ...line])
    : [[]];
  const targetWhere = a.superAdmin ? '1=1' : a.head ? 'p.department_id = ?' : `p.department_id = ? AND t.user_id IN (${socialMarks([...line, a.id])})`;
  const targetValues = a.superAdmin ? [] : a.head ? [a.departmentId] : [a.departmentId, ...line, a.id];
  const [targets] = await pool.execute(`SELECT t.user_id,t.period,t.units,p.full_name name FROM hostinger_social_targets t JOIN profiles p ON p.id=t.user_id WHERE ${targetWhere} ORDER BY p.full_name LIMIT 600`, targetValues);
  const done = await achieved(pool, [...new Set(targets.map((t) => t.user_id))], now);
  return {
    canManage: a.manager,
    recurring: recurring.map((r) => ({ id: r.id, title: r.title, category: r.category, priority: r.priority, instructions: r.instructions, target: Number(r.target), frequency: r.frequency, durationHours: Number(r.duration_hours), nextRun: socialIso(r.next_run), active: Boolean(r.active), assignee: r.assignee ?? null })),
    targets: targets.map((t) => ({ userId: t.user_id, name: t.name, period: t.period, units: Number(t.units), achieved: done.get(`${t.user_id}:${t.period}`) ?? 0 })),
  };
}

/** Creates the tasks that repeating briefs are due for. Each brief is locked and moved to its next run in the
 * same transaction, so two server processes can never create the same task twice. */
export async function runSocialRecurring(pool, now = new Date()) {
  try {
    return await withTransaction(pool, async (c) => {
      const [due] = await c.execute('SELECT * FROM hostinger_social_recurring WHERE active = 1 AND next_run <= ? ORDER BY next_run LIMIT 20 FOR UPDATE', [socialSqlDate(now.toISOString())]);
      let created = 0;
      for (const r of due) {
        const run = new Date(socialIso(r.next_run));
        await c.execute('UPDATE hostinger_social_recurring SET next_run = ? WHERE id = ?', [socialSqlDate(nextRecurringRun(run, r.frequency, now).toISOString()), r.id]);
        const [people] = await c.execute("SELECT p.id FROM profiles p WHERE p.id = ? AND p.is_active = 1 AND p.department_id = ? AND EXISTS(SELECT 1 FROM user_roles u WHERE u.user_id=p.id AND u.role='team_member')", [r.assignee_id, r.department_id]);
        // A brief whose employee left the team stops instead of assigning work to someone who cannot open it.
        if (!people.length) { await c.execute('UPDATE hostinger_social_recurring SET active = 0 WHERE id = ?', [r.id]); continue; }
        const id = randomUUID();
        const deadlineAt = new Date(run.getTime() + Number(r.duration_hours) * 3600000);
        await c.execute('INSERT INTO hostinger_social_tasks (id,department_id,manager_id,assignee_id,title,category,priority,instructions,start_at,deadline,target) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [id, r.department_id, r.manager_id, r.assignee_id, r.title, r.category, r.priority, r.instructions, socialSqlDate(run.toISOString()), socialSqlDate(deadlineAt.toISOString()), r.target]);
        await c.execute('INSERT INTO hostinger_social_task_extras (task_id,recurring_id) VALUES (?,?)', [id, r.id]);
        await c.execute('INSERT INTO hostinger_social_events (id,task_id,actor_id,action,note) VALUES (?,?,?,?,?)', [randomUUID(), id, r.manager_id, 'assigned', `Repeats ${r.frequency}. ${r.instructions}`]);
        await socialNotify(c, r.assignee_id, 'New social work assigned', r.title);
        created += 1;
      }
      return { created };
    });
  } catch (error) {
    if (error?.code === 'ER_NO_SUCH_TABLE') return { created: 0, tablesMissing: true };
    throw error;
  }
}
