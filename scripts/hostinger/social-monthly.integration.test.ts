import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';
import { currentMonth, dayEnd, monthRange, monthlyProgress, monthlyTargets, progressStage } from '../../deploy/hostinger/mysql/social-rules.mjs';
import { socialMonthly } from '../../deploy/hostinger/mysql/social-monthly.mjs';
import { linkSocialHrms } from './social-hrms';

const socketPath = process.env['HOSTINGER_TEST_SOCKET'];
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from('creative')]).toString('base64');

const task = (status: string, deadline: string, seconds = 0) => ({ status, deadline, seconds });
const row = (title: string, assigneeId: string, deadline: string, category = 'social_media', workType = 'reels') => ({ title, category, workType, instructions: `Brief for ${title}`, assigneeId, deadline });
const titles = (body: { tasks: { title: string }[] }) => body.tasks.map((t) => t.title).toSorted();

const target = (status: string, units: number, posts = 0, published = 0) => ({ status, target: units, delivered: units, posts, published });

describe('monthly plan rules', () => {
  it('puts a task in the month of its deadline, India time', () => {
    expect(monthRange('2027-03')).toEqual({ start: new Date('2027-02-28T18:30:00Z'), end: new Date('2027-03-31T18:30:00Z') });
    expect(monthRange('2027-13')).toBeNull();
    expect(monthRange('March')).toBeNull();
    expect(currentMonth(new Date('2027-02-28T19:00:00Z'))).toBe('2027-03');
    expect(dayEnd('2027-03-31')).toEqual(new Date('2027-03-31T18:29:59Z'));
    expect(dayEnd('2027-02-30')).toBeNull();
  });
  it('counts approved work as completed, whether or not it has been published', () => {
    expect(['approved', 'scheduled', 'published', 'completed'].map(progressStage)).toEqual(['completed', 'completed', 'completed', 'completed']);
    expect(['submitted', 'under_review', 'head_review'].map(progressStage)).toEqual(['under_review', 'under_review', 'under_review']);
    expect(['in_progress', 'revision_required'].map(progressStage)).toEqual(['in_progress', 'in_progress']);
    expect(progressStage('assigned')).toBe('pending');
  });
  it('works out the month as completed tasks against assigned tasks', () => {
    const now = new Date('2027-03-15T00:00:00Z');
    expect(monthlyProgress([task('approved', '2027-03-10T00:00:00Z', 3600), task('in_progress', '2027-03-20T00:00:00Z', 1800), task('assigned', '2027-03-12T00:00:00Z'), task('submitted', '2027-03-25T00:00:00Z')], now))
      .toEqual({ total: 4, completed: 1, inProgress: 1, pending: 1, underReview: 1, overdue: 1, percent: 25, workedSeconds: 5400 });
    expect(monthlyProgress([], now)).toEqual({ total: 0, completed: 0, inProgress: 0, pending: 0, underReview: 0, overdue: 0, percent: 0, workedSeconds: 0 });
  });
  it('counts work targets on approval and publishing targets only on a confirmed post', () => {
        expect(monthlyTargets([target('submitted', 3), target('approved', 2, 2, 0), target('published', 1, 2, 1), target('assigned', 1)]))
      .toEqual({ work: { assigned: 7, completed: 3, remaining: 4 }, publishing: { assigned: 4, published: 1, remaining: 3 } });
    expect(monthlyTargets([])).toEqual({ work: { assigned: 0, completed: 0, remaining: 0 }, publishing: { assigned: 0, published: 0, remaining: 0 } });
  });
});

describe.skipIf(!socketPath)('Hostinger monthly task planning and progress on isolated MySQL', () => {
  let pool: mysql.Pool, handler: (r: Request) => Promise<Response>;
  const origin = 'https://crm.example.invalid';
  const admin = randomUUID(), head = randomUUID(), manager = randomUUID(), other = randomUUID(), editor = randomUUID(), designer = randomUUID(), trainee = randomUUID(), outsider = randomUUID();
  const social = randomUUID(), design = randomUUID();
  const tokens = new Map<string, string>();
  // Next month, so every planned deadline is still ahead whenever the test runs.
  const next = new Date(Date.now() + 5.5 * 3600000); next.setUTCDate(1); next.setUTCMonth(next.getUTCMonth() + 1);
  const month = next.toISOString().slice(0, 7);
  const day = (n: number) => `${month}-${String(n).padStart(2, '0')}`;
  const after = new Date(monthRange(month)!.end.getTime() + 3600000);
  async function call(id: string, action: string, data?: unknown, headers: Record<string, string> = {}) {
    const cookie = `__Host-crm_session=${tokens.get(id)}`;
    const res = await handler(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin, cookie, ...headers }, body: JSON.stringify(data === undefined ? { action } : { action, data }) }));
    return { status: res.status, body: await res.json() };
  }
  const change = (id: string, data: unknown) => call(id, 'social-change', data, { 'x-crm-upload': 'social' });
  const report = async (id: string, data: Record<string, unknown> = {}) => (await call(id, 'social-monthly', { month, ...data })).body;
  let ids: string[] = [];

  beforeAll(async () => {
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('DROP DATABASE IF EXISTS social_monthly_test; CREATE DATABASE social_monthly_test'); await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'social_monthly_test', multipleStatements: true, timezone: 'Z', dateStrings: true });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/all-additive-tables.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    await pool.execute("INSERT INTO departments (id,name,head_id) VALUES (?,'Social Media',?),(?,'Design',NULL)", [social, head, design]);
    const people: [string, string, string | null, string | null, string][] = [
      [admin, 'super_admin', null, null, 'Director'], [head, 'team_head', social, null, 'Social Media Head'], [manager, 'team_member', social, head, 'Social Media Manager'], [other, 'team_member', social, head, 'Social Media Manager'],
      [editor, 'team_member', social, manager, 'Video Editor'], [designer, 'team_member', social, manager, 'Graphic Designer'], [trainee, 'team_member', social, other, 'Videographer'], [outsider, 'team_member', design, null, 'Draftsman'],
    ];
    for (const [id, role, dept, mgr, designation] of people) {
      await pool.execute('INSERT INTO profiles (id,email,full_name,phone,is_active,joined_on,department_id,manager_id,designation) VALUES (?,?,?,?,1,?,?,?,?)', [id, `${id}@example.invalid`, designation, '+919800000001', '2026-01-01', dept, mgr, designation]);
      await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)', [randomUUID(), id, role]);
      await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?,?,UTC_TIMESTAMP(6))', [id, `${id}@example.invalid`]);
      const s = createSession(); tokens.set(id, s.token); await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)', [s.tokenHash, id, s.expiresAt]);
    }
    await linkSocialHrms(pool, social);
    handler = createAccountHandler({ pool, origin, consumeRateLimit: async () => true });
  });
  afterAll(async () => { if (pool) { await pool.query('DROP DATABASE social_monthly_test'); await pool.end(); } });

  it('lets a Manager assign a whole month of tasks in one go, each with its category, instructions, employee and deadline', async () => {
    const saved = await call(manager, 'social-plan-month', { month, tasks: [row('Reel one', editor, day(5)), row('Reel two', editor, day(12)), row('Brochure', editor, day(20), 'marketing', 'marketing_creative'), row('Festival poster', designer, day(25))] });
    expect(saved.status).toBe(201);
    expect(saved.body.created).toBe(4);
    ids = saved.body.ids;
    const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT title,category,instructions,assignee_id,manager_id,status,deadline FROM hostinger_social_tasks ORDER BY deadline');
    expect(rows.map((r) => [r['title'], r['category'], r['instructions'], r['assignee_id'], r['status']])).toEqual([
      ['Reel one', 'social_media', 'Brief for Reel one', editor, 'assigned'], ['Reel two', 'social_media', 'Brief for Reel two', editor, 'assigned'],
      ['Brochure', 'marketing', 'Brief for Brochure', editor, 'assigned'], ['Festival poster', 'social_media', 'Brief for Festival poster', designer, 'assigned'],
    ]);
    expect(new Date(`${String(rows[0]?.['deadline']).replace(' ', 'T')}Z`)).toEqual(dayEnd(day(5)));
    // One notice per employee for the whole plan, not one per task.
    const [notes] = await pool.query<mysql.RowDataPacket[]>('SELECT user_id,body FROM notifications WHERE user_id IN (?) ORDER BY body', [[editor, designer]]);
    expect(notes.map((n) => [n['user_id'], String(n['body']).split('.')[0]])).toEqual([[designer, '1 task assigned to you'], [editor, '3 tasks assigned to you']]);
  });

  it('refuses a plan from an employee, for someone outside the reporting line, or with a deadline outside the month, and saves none of it', async () => {
    expect((await call(editor, 'social-plan-month', { month, tasks: [row('Own plan', designer, day(8))] })).status).toBe(403);
    expect((await call(manager, 'social-plan-month', { month, tasks: [row('Allowed', editor, day(8)), row('Not mine', trainee, day(9))] })).status).toBe(403);
    const outside = await call(manager, 'social-plan-month', { month, tasks: [row('Allowed', editor, day(8)), row('Wrong month', editor, '2020-01-10')] });
    expect(outside.status).toBe(400);
    expect(outside.body.error).toMatch(/inside the chosen month/);
    expect((await call(manager, 'social-plan-month', { month, tasks: [] })).status).toBe(400);
    const [count] = await pool.query<mysql.RowDataPacket[]>('SELECT COUNT(*) n FROM hostinger_social_tasks');
    expect(Number(count[0]?.['n'])).toBe(4);
  });

  it('counts a task added during the month through Assign work, and leaves out work due in another month', async () => {
    const range = monthRange(month)!;
    const extra = await call(manager, 'social-create', { title: 'Extra story', category: 'social_media', priority: 'medium', assigneeId: editor, instructions: 'Added later', startAt: new Date().toISOString(), deadline: new Date(range.start.getTime() + 15 * 86400000).toISOString(), target: 1 });
    expect(extra.status).toBe(201);
    ids.push(String(extra.body.id));
    expect((await call(manager, 'social-create', { title: 'Later month', category: 'social_media', priority: 'medium', assigneeId: editor, instructions: 'Not this month', startAt: new Date().toISOString(), deadline: new Date(range.end.getTime() + 86400000).toISOString(), target: 1 })).status).toBe(201);
    expect(titles(await report(manager))).toEqual(['Brochure', 'Extra story', 'Festival poster', 'Reel one', 'Reel two']);
  });

  it('follows the usual workflow and counts approved work as completed before anything is published', async () => {
    const [one, two, , , extra] = ids;
    const file = { name: 'cut.png', mime: 'image/png', data: png };
    await change(editor, { id: one, action: 'start' });
    await change(editor, { id: one, action: 'submit', delivered: 1, file });
    await change(manager, { id: one, action: 'review' });
    expect((await change(manager, { id: one, action: 'approve', quality: 4 })).status).toBe(200);
    expect((await change(editor, { id: two, action: 'start' })).status).toBe(200);
    await change(editor, { id: extra, action: 'start' });
    expect((await change(editor, { id: extra, action: 'submit', delivered: 1, file })).status).toBe(200);
    // Three pieces of tracked work, an hour and a half each.
    await pool.query("UPDATE hostinger_social_time_entries SET started_at='2027-01-01 00:00:00', ended_at='2027-01-01 01:30:00'");
    const mine = await report(editor);
    // Reel one is social media work that is approved but not published: it is completed for the employee all the same.
    expect(mine.tasks.find((t: { title: string }) => t.title === 'Reel one')).toMatchObject({ status: 'approved', stage: 'completed', overdue: false, workedSeconds: 5400 });
    expect(mine.totals).toEqual({ total: 4, completed: 1, inProgress: 1, pending: 1, underReview: 1, overdue: 0, percent: 25, workedSeconds: 16200 });
    expect(mine.employees).toHaveLength(1);
  });

  it('updates the month\'s targets by itself: work on approval, a post only once it is published, and a retry never twice', async () => {
    const [one] = ids;
    // Reel one is approved, Extra story is only submitted: one of four work targets is met, and nothing is queued for a platform yet.
    expect((await report(editor)).targets).toEqual({ work: { assigned: 4, completed: 1, remaining: 3 }, publishing: { assigned: 0, published: 0, remaining: 0 } });
    // A post queued for a later time: its entry is "scheduled" until the platform has it.
    await pool.execute("INSERT INTO hostinger_social_publications (id,task_id,platform,scheduled_at,status) VALUES (?,?,'instagram',TIMESTAMPADD(HOUR,1,UTC_TIMESTAMP(6)),'scheduled')", [randomUUID(), one]);
    await pool.execute("UPDATE hostinger_social_tasks SET status='scheduled' WHERE id = ?", [one]);
    // Scheduled is not published.
    expect((await report(editor)).targets.publishing).toEqual({ assigned: 1, published: 0, remaining: 1 });
    expect((await change(manager, { id: one, action: 'publish', platform: 'instagram', url: 'https://www.instagram.com/p/example/' })).status).toBe(200);
    expect((await report(editor)).targets.publishing).toEqual({ assigned: 1, published: 1, remaining: 0 });
    // The same platform confirmed again after a retry: still one post.
    for (let i = 0; i < 2; i += 1) await pool.execute("INSERT INTO hostinger_social_publications (id,task_id,platform,scheduled_at,published_at,url,status) VALUES (?,?,'instagram',NULL,UTC_TIMESTAMP(6),'https://www.instagram.com/p/example/','published') ON DUPLICATE KEY UPDATE published_at=VALUES(published_at),url=VALUES(url),status=VALUES(status)", [randomUUID(), one]);
    // A second platform that is still waiting adds to what is assigned, not to what is published.
    await pool.execute("INSERT INTO hostinger_social_publications (id,task_id,platform,scheduled_at,published_at,url,status) VALUES (?,?,'facebook',UTC_TIMESTAMP(6),NULL,NULL,'scheduled')", [randomUUID(), one]);
    const after = await report(editor);
    expect(after.targets).toEqual({ work: { assigned: 4, completed: 1, remaining: 3 }, publishing: { assigned: 2, published: 1, remaining: 1 } });
    expect(after.tasks.find((t: { title: string }) => t.title === 'Reel one')).toMatchObject({ stage: 'completed', posts: 2, published: 1 });
    expect((await report(manager)).targets.work).toEqual({ assigned: 5, completed: 1, remaining: 4 });
  });

  it('marks unfinished work overdue once its deadline has passed, never the completed work', async () => {
    const late = await socialMonthly(pool, tokens.get(editor), { month }, after);
    expect(late.totals).toMatchObject({ total: 4, completed: 1, overdue: 3, percent: 25 });
    expect(late.tasks.filter((t: { overdue: boolean }) => t.overdue).map((t: { title: string }) => t.title).toSorted()).toEqual(['Brochure', 'Extra story', 'Reel two']);
  });

  it('filters by employee, month and Marketing / Social Media', async () => {
    expect(titles(await report(manager, { category: 'marketing' }))).toEqual(['Brochure']);
    expect(titles(await report(manager, { category: 'social_media' }))).toEqual(['Extra story', 'Festival poster', 'Reel one', 'Reel two']);
    // Work type: chosen in the plan and in Assign work; a task saved without one reads as Other.
    expect(titles(await report(manager, { workType: 'marketing_creative' }))).toEqual(['Brochure']);
    expect(titles(await report(manager, { workType: 'reels' }))).toEqual(['Festival poster', 'Reel one', 'Reel two']);
    expect(titles(await report(manager, { workType: 'other' }))).toEqual(['Extra story']);
    const typed = await call(manager, 'social-create', { title: 'Cover image', category: 'social_media', workType: 'thumbnail', priority: 'medium', assigneeId: designer, instructions: 'Thumbnail for the reel', startAt: new Date().toISOString(), deadline: dayEnd(day(26))!.toISOString(), target: 1 });
    expect(typed.status).toBe(201);
    const thumbs = await report(manager, { workType: 'thumbnail' });
    expect(thumbs.tasks.map((t: { title: string; workType: string }) => [t.title, t.workType])).toEqual([['Cover image', 'thumbnail']]);
    await pool.execute('DELETE FROM hostinger_social_tasks WHERE id = ?', [typed.body.id]);
    expect((await call(manager, 'social-monthly', { month, workType: 'podcast' })).status).toBe(400);
    expect((await call(manager, 'social-plan-month', { month, tasks: [{ ...row('Bad type', editor, day(9)), workType: 'podcast' }] })).status).toBe(400);
    const one = await report(manager, { userId: designer });
    expect(titles(one)).toEqual(['Festival poster']);
    expect(one.totals).toMatchObject({ total: 1, pending: 1, percent: 0 });
    const range = monthRange(month)!;
    const following = new Date(range.end.getTime() + 6 * 3600000).toISOString().slice(0, 7);
    expect(titles((await call(manager, 'social-monthly', { month: following })).body)).toEqual(['Later month']);
    expect((await call(manager, 'social-monthly', { month: 'soon' })).status).toBe(400);
  });

  it('shows an employee their own month, a Manager their reporting employees, the Head the department and the Super Admin everything', async () => {
    expect((await call(other, 'social-plan-month', { month, tasks: [row('Shoot day', trainee, day(18))] })).status).toBe(201);
    expect(titles(await report(designer))).toEqual(['Festival poster']);
    expect(titles(await report(trainee))).toEqual(['Shoot day']);
    expect((await call(editor, 'social-monthly', { month, userId: designer })).status).toBe(403);
    expect((await call(manager, 'social-monthly', { month, userId: trainee })).status).toBe(403);
    const team = await report(manager);
    expect(team.employees.map((e: { name: string; total: number; completed: number; percent: number }) => [e.name, e.total, e.completed, e.percent])).toEqual([['Graphic Designer', 1, 0, 0], ['Video Editor', 4, 1, 25]]);
    expect(titles(await report(other))).toEqual(['Shoot day']);
    for (const id of [head, admin]) {
      const all = await report(id);
      expect(all.totals.total).toBe(6);
      expect(all.employees).toHaveLength(3);
    }
    expect((await call(outsider, 'social-monthly', { month })).status).toBe(403);
  });
});
