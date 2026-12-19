/** Node-only: the CRM publishing report and the employee performance report of the analytics dashboard, for chosen days (India time).
 * Both follow the same visibility as every task list: Head the department, a Manager their reporting line, an employee their own work.
 * Post figures here are each post's lifetime totals as last read from the platform; a figure not read is null, never zero. */
import { socialIso, socialScope, socialSqlDate, socialVisible } from './social.mjs';
import { insightRange } from './social-insights.mjs';

const numberOrNull = (value) => (value === null || value === undefined ? null : Number(value));
/** The first moment of a day in India, and of the day after the last, as stored (UTC). */
const bounds = (from, to) => [socialSqlDate(new Date(`${from}T00:00:00+05:30`).toISOString()), socialSqlDate(new Date(Date.parse(`${to}T00:00:00+05:30`) + 86400000).toISOString())];
const COUNTS = ['assigned', 'submitted', 'approved', 'completed', 'onTime', 'revisions', 'published'];

const within = (column) => `${column} >= ? AND ${column} < ?`;
async function employees(pool, scope, [start, end]) {
  const [people] = await pool.execute(`SELECT t.assignee_id id, p.full_name name,
    COALESCE(SUM(${within('t.created_at')}),0) assigned, COALESCE(SUM(${within('t.submitted_at')}),0) submitted, COALESCE(SUM(${within('t.approved_at')}),0) approved,
    COALESCE(SUM(${within('t.completed_at')}),0) completed, COALESCE(SUM(${within('t.approved_at')} AND t.approved_at <= t.deadline),0) on_time,
    COALESCE(SUM(IF(${within('t.created_at')},t.revisions,0)),0) revisions
    FROM hostinger_social_tasks t LEFT JOIN profiles p ON p.id=t.assignee_id WHERE ${scope.where} GROUP BY t.assignee_id,p.full_name ORDER BY p.full_name LIMIT 300`, [...Array.from({ length: 6 }, () => [start, end]).flat(), ...scope.values]);
  const [posts] = await pool.execute(`SELECT t.assignee_id id, COUNT(*) published, SUM(s.views) views, SUM(s.likes) likes, SUM(s.comments) comments, SUM(s.shares) shares
    FROM hostinger_social_publications pb JOIN hostinger_social_tasks t ON t.id=pb.task_id LEFT JOIN hostinger_social_post_analytics s ON s.task_id=pb.task_id AND s.platform=pb.platform
    WHERE pb.status='published' AND ${within('pb.published_at')} AND ${scope.where} GROUP BY t.assignee_id`, [start, end, ...scope.values]);
  const [time] = await pool.execute(`SELECT t.assignee_id id, COALESCE(SUM(TIMESTAMPDIFF(SECOND,e.started_at,COALESCE(e.ended_at,UTC_TIMESTAMP(6)))),0) seconds
    FROM hostinger_social_time_entries e JOIN hostinger_social_tasks t ON t.id=e.task_id WHERE ${within('e.started_at')} AND ${scope.where} GROUP BY t.assignee_id`, [start, end, ...scope.values]);
  return people.map((p) => {
    const mine = posts.find((row) => row.id === p.id), worked = time.find((row) => row.id === p.id);
    return {
      id: p.id, name: p.name ?? 'Former employee', assigned: Number(p.assigned), submitted: Number(p.submitted), approved: Number(p.approved), completed: Number(p.completed), onTime: Number(p.on_time), revisions: Number(p.revisions),
      published: Number(mine?.published ?? 0), views: numberOrNull(mine?.views), likes: numberOrNull(mine?.likes), comments: numberOrNull(mine?.comments), shares: numberOrNull(mine?.shares), trackedSeconds: Number(worked?.seconds ?? 0),
    };
  });
}
const totals = (rows) => Object.fromEntries(COUNTS.map((name) => [name, rows.reduce((sum, row) => sum + row[name], 0)]));

/** input: { from?: 'YYYY-MM-DD', to?: 'YYYY-MM-DD' }. */
export async function socialWorkReport(pool, token, input, now = new Date()) {
  const range = insightRange(input, now);
  const a = await socialScope(pool, token);
  const scope = socialVisible(a);
  const current = bounds(range.from, range.to), before = bounds(range.previous.from, range.previous.to);
  const people = await employees(pool, scope, current);
  const [rows] = await pool.execute(`SELECT pb.task_id,pb.platform,pb.status,pb.url,pb.published_at,pb.scheduled_at,t.title,t.category,p.full_name assignee,s.views,s.likes,s.comments,s.shares,s.reach,s.fetched_at
    FROM hostinger_social_publications pb JOIN hostinger_social_tasks t ON t.id=pb.task_id LEFT JOIN profiles p ON p.id=t.assignee_id
    LEFT JOIN hostinger_social_post_analytics s ON s.task_id=pb.task_id AND s.platform=pb.platform
    WHERE COALESCE(pb.published_at,pb.scheduled_at) >= ? AND COALESCE(pb.published_at,pb.scheduled_at) < ? AND ${scope.where} ORDER BY COALESCE(pb.published_at,pb.scheduled_at) DESC LIMIT 500`, [...current, ...scope.values]);
  const [failed] = await pool.execute(`SELECT j.platform, COUNT(*) n FROM hostinger_social_publish_jobs j JOIN hostinger_social_tasks t ON t.id=j.task_id WHERE j.status='failed' AND j.run_at >= ? AND j.run_at < ? AND ${scope.where} GROUP BY j.platform`, [...current, ...scope.values]);
  return {
    ...range, canManage: a.manager,
    employees: people.filter((p) => COUNTS.some((name) => p[name] > 0) || p.trackedSeconds > 0),
    totals: totals(people), previousTotals: totals(await employees(pool, scope, before)),
    failed: failed.map((row) => ({ platform: row.platform, count: Number(row.n) })),
    publications: rows.map((r) => ({
      taskId: r.task_id, platform: r.platform, status: r.status, url: r.url ?? null, publishedAt: socialIso(r.published_at), scheduledAt: socialIso(r.scheduled_at), title: r.title, category: r.category, assignee: r.assignee ?? null,
      views: numberOrNull(r.views), likes: numberOrNull(r.likes), comments: numberOrNull(r.comments), shares: numberOrNull(r.shares), reach: numberOrNull(r.reach), readAt: socialIso(r.fetched_at),
    })),
  };
}
