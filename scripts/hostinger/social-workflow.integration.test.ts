import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';
import { linkSocialHrms } from './social-hrms';
import { runSocialRecurring } from '../../deploy/hostinger/mysql/social-workflow.mjs';

const socketPath = process.env.HOSTINGER_TEST_SOCKET;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from('creative')]).toString('base64');
const hours = (n: number) => new Date(Date.now() + n * 3600000).toISOString();

describe.skipIf(!socketPath)('Hostinger social work details: shoots, steps, time, deadline requests, repeating work and targets on isolated MySQL', () => {
  let pool: mysql.Pool, handler: (r: Request) => Promise<Response>;
  const origin = 'https://crm.example.invalid';
  const head = randomUUID(), manager = randomUUID(), editor = randomUUID(), designer = randomUUID(), camera = randomUUID(), outsider = randomUUID();
  const social = randomUUID(), design = randomUUID();
  const tokens = new Map<string, string>();
  async function call(id: string, action: string, data?: unknown, headers: Record<string, string> = {}) {
    const cookie = `__Host-crm_session=${tokens.get(id)}`;
    const res = await handler(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin, cookie, ...headers }, body: JSON.stringify(data === undefined ? { action } : { action, data }) }));
    return { status: res.status, body: await res.json() };
  }
  const upload = { 'x-crm-upload': 'social' };
  const change = (id: string, data: unknown) => call(id, 'social-change', data, upload);
  const work = (id: string, data: unknown) => call(id, 'social-work', data);
  const brief = (over: Record<string, unknown> = {}) => ({ title: 'Site walkthrough reel', category: 'social_media', priority: 'high', assigneeId: editor, instructions: 'Sixty second reel', startAt: hours(-1), deadline: hours(48), target: 2, ...over });
  const file = { name: 'cut.png', mime: 'image/png', data: png };
  async function create(over: Record<string, unknown> = {}) {
    const res = await call(manager, 'social-create', brief(over));
    expect(res.status).toBe(201);
    return String(res.body.id);
  }
  async function approve(id: string, by = editor) {
    expect((await change(by, { id, action: 'start' })).status).toBe(200);
    expect((await change(by, { id, action: 'submit', delivered: 2, file })).status).toBe(200);
    expect((await change(manager, { id, action: 'review' })).status).toBe(200);
    expect((await change(manager, { id, action: 'approve', quality: 4 })).status).toBe(200);
  }
  async function one(sql: string, values: unknown[]) {
    const [rows] = await pool.query<mysql.RowDataPacket[]>(sql, values);
    return rows[0];
  }

  beforeAll(async () => {
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('CREATE DATABASE social_workflow_test'); await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'social_workflow_test', multipleStatements: true, timezone: 'Z', dateStrings: true });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/social-schema.sql', 'mysql/social-workflow-schema.sql', 'mysql/social-media-schema.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    await pool.execute("INSERT INTO departments (id,name,head_id) VALUES (?,'Social Media',?),(?,'Design',NULL)", [social, head, design]);
    const people: [string, string, string | null, string | null, string][] = [
      [head, 'team_head', social, null, 'Social Media Head'], [manager, 'team_member', social, head, 'Social Media Manager'],
      [editor, 'team_member', social, manager, 'Video Editor'], [designer, 'team_member', social, manager, 'Graphic Designer'],
      [camera, 'team_member', social, manager, 'Videographer'], [outsider, 'team_member', design, null, 'Draftsman'],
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
  afterAll(async () => { if (pool) { await pool.query('DROP DATABASE social_workflow_test'); await pool.end(); } });

  it('gives one brief to several employees as separate tasks, and needs at least one employee from the team', async () => {
    const res = await call(manager, 'social-create', brief({ assigneeId: undefined, assigneeIds: [editor, designer, editor] }));
    expect(res.status).toBe(201);
    expect(res.body.ids).toHaveLength(2);
    const board = (await call(manager, 'social-board')).body;
    const mine = board.tasks.filter((t: { id: string }) => res.body.ids.includes(t.id));
    expect(mine.map((t: { assignee_id: string }) => t.assignee_id).toSorted()).toEqual([editor, designer].toSorted());
    expect(new Set(mine.map((t: { group_id: string }) => t.group_id)).size).toBe(1);
    expect(mine[0].group_id).not.toBeNull();
    expect((await call(manager, 'social-create', brief({ assigneeId: undefined }))).status).toBe(400);
    expect((await call(manager, 'social-create', brief({ assigneeId: undefined, assigneeIds: [editor, outsider] }))).status).toBe(403);
    // Each employee sees only their own copy.
    const own = (await call(designer, 'social-board')).body.tasks.filter((t: { id: string }) => res.body.ids.includes(t.id));
    expect(own).toHaveLength(1);
  });

  it('holds work that needs a shoot until the Videographer hands over the raw footage', async () => {
    expect((await call(manager, 'social-create', brief({ needsShoot: true }))).status).toBe(400);
    expect((await call(manager, 'social-create', brief({ needsShoot: true, videographerId: outsider }))).status).toBe(403);
    const id = await create({ needsShoot: true, videographerId: camera, shootLocation: 'Whitefield site' });
    expect((await change(editor, { id, action: 'start' })).status).toBe(409);
    expect((await work(editor, { op: 'shoot-start', id })).status).toBe(403);
    // The Videographer opens the task, but it is not their work to submit and it stays out of their score.
    const seen = (await call(camera, 'social-board')).body;
    expect(seen.tasks.some((t: { id: string }) => t.id === id)).toBe(true);
    expect(seen.performance.total).toBe(0);
    expect((await work(camera, { op: 'shoot-start', id })).status).toBe(200);
    expect((await work(camera, { op: 'shoot-start', id })).status).toBe(409);
    expect((await work(camera, { op: 'shoot-done', id })).status).toBe(400);
    expect((await work(camera, { op: 'shoot-done', id, footageUrl: 'http://drive.example.invalid/raw' })).status).toBe(400);
    expect((await work(camera, { op: 'shoot-done', id, footageUrl: 'https://drive.example.invalid/raw', note: 'Four clips' })).status).toBe(200);
    const extras = (await call(editor, 'social-extras', { id })).body;
    expect(extras.shoot).toMatchObject({ status: 'footage_uploaded', location: 'Whitefield site', footageUrl: 'https://drive.example.invalid/raw', videographer: 'Videographer', mine: false });
    expect((await change(editor, { id, action: 'start' })).status).toBe(200);
    expect((await change(camera, { id, action: 'submit', delivered: 1, file })).status).toBe(409);
  });

  it('accepts raw footage as an uploaded file from the Videographer only, and reference files from the manager only', async () => {
    const id = await create({ needsShoot: true, videographerId: camera });
    expect((await call(editor, 'social-upload', { id, kind: 'footage', file }, upload)).status).toBe(403);
    expect((await call(editor, 'social-upload', { id, kind: 'brief', file }, upload)).status).toBe(403);
    expect((await call(manager, 'social-upload', { id, kind: 'brief', file }, upload)).status).toBe(201);
    // The large-upload header belongs to the upload actions only.
    expect((await call(camera, 'social-upload', { id, kind: 'footage', file })).status).toBe(400);
    expect((await call(camera, 'social-upload', { id, kind: 'footage', file }, upload)).status).toBe(201);
    expect((await work(camera, { op: 'shoot-done', id })).status).toBe(200);
    const detail = (await call(editor, 'social-detail', { id })).body;
    expect(detail.files.map((f: { kind: string }) => f.kind).toSorted()).toEqual(['brief', 'footage']);
    expect((await call(camera, 'social-upload', { id, kind: 'footage', file }, upload)).status).toBe(409);
  });

  it('starts work that waits on another task only after that task is approved', async () => {
    const first = await create({ title: 'Script and storyboard', assigneeId: designer });
    const second = await create({ title: 'Edit the reel', blockedBy: first });
    expect((await change(editor, { id: second, action: 'start' })).status).toBe(409);
    expect((await call(editor, 'social-extras', { id: second })).body.blocker).toMatchObject({ id: first, title: 'Script and storyboard', status: 'assigned' });
    await approve(first, designer);
    expect((await change(editor, { id: second, action: 'start' })).status).toBe(200);
  });

  it('keeps steps in order and refuses submission until every step is done', async () => {
    const id = await create({ subtasks: [{ title: 'Rough cut' }, { title: 'Colour grade', afterPrevious: true }] });
    expect((await work(editor, { op: 'subtask-add', id, title: 'Export', afterPrevious: true })).status).toBe(403);
    expect((await work(manager, { op: 'subtask-add', id, title: 'Export', afterPrevious: true })).status).toBe(200);
    expect((await change(editor, { id, action: 'start' })).status).toBe(200);
    const steps = (await call(editor, 'social-extras', { id })).body.subtasks;
    expect(steps.map((s: { title: string; open: boolean }) => [s.title, s.open])).toEqual([['Rough cut', true], ['Colour grade', false], ['Export', false]]);
    expect((await work(editor, { op: 'subtask-toggle', id, subtaskId: steps[1].id, done: true })).status).toBe(409);
    expect((await work(manager, { op: 'subtask-toggle', id, subtaskId: steps[0].id, done: true })).status).toBe(409);
    expect((await work(editor, { op: 'subtask-toggle', id, subtaskId: steps[0].id, done: true })).status).toBe(200);
    expect((await work(editor, { op: 'subtask-toggle', id, subtaskId: steps[1].id, done: true })).status).toBe(200);
    expect((await change(editor, { id, action: 'submit', delivered: 2, file })).status).toBe(409);
    expect((await work(manager, { op: 'subtask-remove', id, subtaskId: steps[2].id })).status).toBe(200);
    expect((await change(editor, { id, action: 'submit', delivered: 2, file })).status).toBe(200);
  });

  it('tracks working time across pause and resume, for the assigned employee only', async () => {
    const id = await create();
    expect((await work(editor, { op: 'pause', id })).status).toBe(409);
    expect((await change(editor, { id, action: 'start' })).status).toBe(200);
    expect((await work(editor, { op: 'resume', id })).status).toBe(409);
    expect((await work(manager, { op: 'pause', id })).status).toBe(409);
    await pool.execute('UPDATE hostinger_social_time_entries SET started_at = started_at - INTERVAL 90 MINUTE WHERE task_id = ?', [id]);
    expect((await work(editor, { op: 'pause', id })).status).toBe(200);
    expect((await work(editor, { op: 'pause', id })).status).toBe(409);
    let time = (await call(manager, 'social-extras', { id })).body.time;
    expect(time.running).toBe(false);
    expect(time.seconds).toBeGreaterThanOrEqual(5400);
    expect(time.seconds).toBeLessThan(5460);
    expect((await work(editor, { op: 'resume', id })).status).toBe(200);
    time = (await call(manager, 'social-extras', { id })).body.time;
    expect(time).toMatchObject({ running: true });
    expect(time.entries).toHaveLength(2);
    // Submitting stops the clock.
    expect((await change(editor, { id, action: 'submit', delivered: 2, file })).status).toBe(200);
    expect((await call(manager, 'social-extras', { id })).body.time.running).toBe(false);
  });

  it('moves a deadline only when the manager approves a later date the employee asked for', async () => {
    const id = await create();
    const later = hours(96);
    expect((await work(designer, { op: 'request-deadline', id, deadline: later, reason: 'Client changed the script' })).status).toBe(403);
    expect((await work(editor, { op: 'request-deadline', id, deadline: hours(24), reason: 'Client changed the script' })).status).toBe(400);
    expect((await work(editor, { op: 'request-deadline', id, deadline: later, reason: 'Client changed the script' })).status).toBe(200);
    expect((await work(editor, { op: 'request-deadline', id, deadline: hours(120), reason: 'Second ask' })).status).toBe(409);
    const before = await one('SELECT deadline FROM hostinger_social_tasks WHERE id = ?', [id]);
    const requestId = (await call(editor, 'social-extras', { id })).body.deadlineRequests[0].id;
    expect((await work(editor, { op: 'decide-deadline', id, requestId, approve: true })).status).toBe(403);
    expect((await work(manager, { op: 'decide-deadline', id, requestId, approve: false, note: 'Keep the date' })).status).toBe(200);
    expect((await one('SELECT deadline FROM hostinger_social_tasks WHERE id = ?', [id]))?.deadline).toBe(before?.deadline);
    expect((await work(manager, { op: 'decide-deadline', id, requestId, approve: true })).status).toBe(409);
    expect((await work(editor, { op: 'request-deadline', id, deadline: later, reason: 'Footage arrived late' })).status).toBe(200);
    const second = (await call(manager, 'social-extras', { id })).body.deadlineRequests[0];
    expect(second).toMatchObject({ status: 'pending', requestedBy: 'Video Editor' });
    expect((await work(manager, { op: 'decide-deadline', id, requestId: second.id, approve: true })).status).toBe(200);
    const board = (await call(manager, 'social-board')).body;
    expect(board.tasks.find((t: { id: string }) => t.id === id).deadline).toBe(later);
  });

  it('creates each repeating task exactly once when it is due, and stops when the employee leaves the team', async () => {
    const firstRun = hours(-2);
    const input = { op: 'save-recurring', title: 'Daily story', category: 'social_media', priority: 'medium', instructions: 'Post the site story', target: 1, assigneeId: designer, frequency: 'daily', firstRun, durationHours: 8 };
    expect((await work(editor, input)).status).toBe(403);
    const saved = await work(manager, input);
    expect(saved.status).toBe(200);
    const count = async () => Number((await one("SELECT COUNT(*) n FROM hostinger_social_tasks WHERE title = 'Daily story'", []))?.n);
    expect(await runSocialRecurring(pool)).toEqual({ created: 1 });
    expect(await runSocialRecurring(pool)).toEqual({ created: 0 });
    expect(await count()).toBe(1);
    const planning = (await call(manager, 'social-planning')).body;
    const row = planning.recurring.find((r: { id: string }) => r.id === saved.body.id);
    expect(row).toMatchObject({ title: 'Daily story', frequency: 'daily', active: true, assignee: 'Graphic Designer' });
    expect(new Date(row.nextRun).getTime()).toBeGreaterThan(Date.now());
    // Switched off, nothing is created; switched back on, the missed runs are not made up.
    expect((await work(manager, { op: 'set-recurring', recurringId: saved.body.id, active: false })).status).toBe(200);
    expect(await runSocialRecurring(pool, new Date(Date.now() + 3 * 86400000))).toEqual({ created: 0 });
    expect((await work(manager, { op: 'set-recurring', recurringId: saved.body.id, active: true })).status).toBe(200);
    await pool.execute('UPDATE profiles SET is_active = 0 WHERE id = ?', [designer]);
    expect(await runSocialRecurring(pool, new Date(Date.now() + 3 * 86400000))).toEqual({ created: 0 });
    expect((await one('SELECT active FROM hostinger_social_recurring WHERE id = ?', [saved.body.id]))?.active).toBe(0);
    await pool.execute('UPDATE profiles SET is_active = 1 WHERE id = ?', [designer]);
    expect((await call(editor, 'social-planning')).body).toMatchObject({ canManage: false, recurring: [] });
  });

  it('sets daily, weekly and monthly targets per employee and counts their approved work against them', async () => {
    expect((await work(editor, { op: 'set-target', userId: editor, period: 'daily', units: 5 })).status).toBe(403);
    expect((await work(manager, { op: 'set-target', userId: outsider, period: 'daily', units: 5 })).status).toBe(403);
    await pool.execute('UPDATE hostinger_social_tasks SET submitted_at = NULL, approved_at = NULL, delivered = 0');
    expect((await work(manager, { op: 'set-target', userId: editor, period: 'monthly', units: 40 })).status).toBe(200);
    expect((await work(manager, { op: 'set-target', userId: editor, period: 'daily', units: 3 })).status).toBe(200);
    expect((await work(manager, { op: 'set-target', userId: designer, period: 'weekly', units: 10 })).status).toBe(200);
    const id = await create();
    expect((await change(editor, { id, action: 'start' })).status).toBe(200);
    expect((await change(editor, { id, action: 'submit', delivered: 2, file })).status).toBe(200);
    // Submitted work does not count yet; it counts once it is approved.
    const waiting = (await call(editor, 'social-planning')).body.targets;
    expect(waiting.map((t: { period: string; achieved: number }) => [t.period, t.achieved]).toSorted()).toEqual([['daily', 0], ['monthly', 0]]);
    await change(manager, { id, action: 'review' });
    expect((await change(manager, { id, action: 'approve', quality: 4 })).status).toBe(200);
    const mine = (await call(editor, 'social-planning')).body.targets;
    expect(mine.map((t: { period: string; units: number; achieved: number }) => [t.period, t.units, t.achieved]).toSorted()).toEqual([['daily', 3, 2], ['monthly', 40, 2]]);
    expect((await call(manager, 'social-planning')).body.targets).toHaveLength(3);
    // Zero units removes the target.
    expect((await work(manager, { op: 'set-target', userId: editor, period: 'daily', units: 0 })).status).toBe(200);
    expect((await call(editor, 'social-planning')).body.targets).toHaveLength(1);
  });
});
