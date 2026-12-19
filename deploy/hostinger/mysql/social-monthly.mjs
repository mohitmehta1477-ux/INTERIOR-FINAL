/** Node-only: a month's work planned in one go, and the plain monthly progress report.
 * Nothing new is stored: a task belongs to the month of its deadline (India time), so work added later in the month counts too.
 * Progress is completed tasks against assigned tasks; no weights, scores or rankings.
 * Who sees what follows the same HRMS rules as the task board (`socialVisible`, `socialTracks`). */
import { z } from 'zod';
import { withTransaction } from './transaction.mjs';
import { currentMonth, dayEnd, isOverdue, monthRange, monthlyProgress, monthlyTargets, progressStage, WORK_TYPES } from './social-rules.mjs';
import { socialAddTask, socialBriefShape, socialIso, socialNotify, socialScope, socialSqlDate, socialTeamMember, socialTracks, socialVisible } from './social.mjs';

const uuid = z.string().uuid();
const month = z.string().refine((value) => monthRange(value) !== null);
const category = z.enum(['marketing', 'social_media']);
const workType = z.enum(WORK_TYPES);
const MAX_PLAN_TASKS = 100;
const monthName = (value) => new Date(`${value}-01T00:00:00Z`).toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** The month's tasks this person may see, with the counts for all of them and per employee.
 * input: { month?: 'YYYY-MM', userId?, category? }. An employee only ever gets their own tasks. */
export async function socialMonthly(pool, token, input, now = new Date()) {
  const d = z.object({ month: month.optional(), userId: uuid.optional(), category: category.optional(), workType: workType.optional() }).strict().parse(input ?? {});
  const a = await socialScope(pool, token);
  if (d.userId && d.userId !== a.id && !socialTracks(a, d.userId)) throw new Error('permission-denied');
  const chosen = d.month ?? currentMonth(now);
  const range = monthRange(chosen);
  const scope = socialVisible(a);
  const [rows] = await pool.execute(`SELECT t.id,t.title,t.category,t.status,t.deadline,t.target,t.delivered,t.assignee_id,p.full_name assignee,COALESCE(ty.work_type,'other') work_type,
    (SELECT COUNT(*) FROM hostinger_social_publications b WHERE b.task_id=t.id) posts,
    (SELECT COUNT(*) FROM hostinger_social_publications b WHERE b.task_id=t.id AND b.status='published') published,
    (SELECT COUNT(*) FROM hostinger_social_subtasks s WHERE s.task_id=t.id) steps_total,
    (SELECT COUNT(*) FROM hostinger_social_subtasks s WHERE s.task_id=t.id AND s.done_at IS NOT NULL) steps_done,
    (SELECT COALESCE(SUM(TIMESTAMPDIFF(SECOND,e.started_at,COALESCE(e.ended_at,?))),0) FROM hostinger_social_time_entries e WHERE e.task_id=t.id) seconds
    FROM hostinger_social_tasks t LEFT JOIN profiles p ON p.id=t.assignee_id LEFT JOIN hostinger_social_task_types ty ON ty.task_id=t.id
    WHERE ${scope.where} AND t.deadline >= ? AND t.deadline < ?${d.userId ? ' AND t.assignee_id = ?' : ''}${d.category ? ' AND t.category = ?' : ''}${d.workType ? " AND COALESCE(ty.work_type,'other') = ?" : ''}
    ORDER BY t.deadline, t.title LIMIT 2000`,
  [socialSqlDate(now.toISOString()), ...scope.values, socialSqlDate(range.start.toISOString()), socialSqlDate(range.end.toISOString()), ...(d.userId ? [d.userId] : []), ...(d.category ? [d.category] : []), ...(d.workType ? [d.workType] : [])]);
  const tasks = rows.map((t) => ({ ...t, deadline: socialIso(t.deadline), seconds: Math.max(0, Number(t.seconds)), target: Number(t.target), delivered: Number(t.delivered), posts: Number(t.posts), published: Number(t.published) }));
  const people = [...new Map(tasks.map((t) => [t.assignee_id, t.assignee ?? 'Former employee'])).entries()];
  return {
    month: chosen,
    canManage: a.manager,
    totals: monthlyProgress(tasks, now),
    targets: monthlyTargets(tasks),
    employees: people.map(([id, name]) => ({ id, name, ...monthlyProgress(tasks.filter((t) => t.assignee_id === id), now) })).toSorted((x, y) => x.name.localeCompare(y.name)),
    tasks: tasks.map((t) => ({
      id: t.id, title: t.title, category: t.category, workType: t.work_type, assigneeId: t.assignee_id, assignee: t.assignee ?? null, status: t.status, stage: progressStage(t.status),
      deadline: t.deadline, overdue: isOverdue(t, now),
      stepsDone: Number(t.steps_done), stepsTotal: Number(t.steps_total), workedSeconds: t.seconds, target: t.target, delivered: t.delivered, posts: t.posts, published: t.published,
    })),
  };
}

const planned = z.object({ title: socialBriefShape.title, category, instructions: socialBriefShape.instructions, assigneeId: uuid, deadline: z.string().max(10), workType: workType.default('other'), priority: socialBriefShape.priority.default('medium') }).strict();
/** Head / Manager: many tasks for one month saved together, each with its own category, instructions, employee and deadline day.
 * Either every task is saved or none. Each one is an ordinary task afterwards, worked on and reviewed through the usual steps. */
export async function planSocialMonth(pool, token, input, now = new Date()) {
  const d = z.object({ month, tasks: z.array(planned).min(1).max(MAX_PLAN_TASKS) }).strict().parse(input);
  const range = monthRange(d.month);
  // Work for a month that has not begun starts on its first day; work added during the month starts now.
  const startAt = (range.start > now ? range.start : now).toISOString();
  return withTransaction(pool, async (c) => {
    const a = await socialScope(c, token);
    if (!a.manager) throw new Error('permission-denied');
    const members = new Map(), counts = new Map(), ids = [];
    for (const row of d.tasks) {
      const deadline = dayEnd(row.deadline);
      if (!deadline || deadline < range.start || deadline >= range.end || deadline <= now) throw new Error('social-plan-deadline');
      if (row.assigneeId === a.id) throw new Error('permission-denied');
      if (row.workType === 'ad_campaign' && row.category !== 'marketing') throw new Error('ads-marketing-only');
      if (!members.has(row.assigneeId)) members.set(row.assigneeId, await socialTeamMember(c, a, row.assigneeId));
      ids.push(await socialAddTask(c, a, members.get(row.assigneeId), { title: row.title, category: row.category, workType: row.workType, priority: row.priority, instructions: row.instructions, startAt, deadline: deadline.toISOString(), target: 1 }, {}, true));
      counts.set(row.assigneeId, (counts.get(row.assigneeId) ?? 0) + 1);
    }
    for (const [id, count] of counts) await socialNotify(c, id, `Work planned for ${monthName(d.month)}`, `${count} task${count === 1 ? '' : 's'} assigned to you. Open Monthly plan to see them.`);
    return { created: ids.length, ids };
  });
}
