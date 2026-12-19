import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';
import { linkedDepartmentId, reportingChain } from '../../deploy/hostinger/mysql/social-rules.mjs';
import { linkSocialHrms, type Positions } from './social-hrms';

const socketPath = process.env['HOSTINGER_TEST_SOCKET'];
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from('creative')]).toString('base64');
const hours = (n: number) => new Date(Date.now() + n * 3600000).toISOString();
const brief = (assigneeId: string, title: string, over: Record<string, unknown> = {}) => ({ title, category: 'marketing', priority: 'medium', assigneeId, instructions: 'Festival creative', startAt: hours(-1), deadline: hours(24), target: 1, ...over });
const ids = (rows: { id: string }[]) => rows.map((r) => r.id).toSorted();
const recurring = (assigneeId: string, title: string) => ({ op: 'save-recurring', title, category: 'social_media', priority: 'medium', instructions: 'Post the site story', target: 1, assigneeId, frequency: 'daily', firstRun: hours(24), durationHours: 8 });

describe('Social Media reporting line rules', () => {
  it('finds everyone below a person at any depth, never the person, even when records loop', () => {
    const people = [{ id: 'head', manager_id: null }, { id: 'a', manager_id: 'head' }, { id: 'a1', manager_id: 'a' }, { id: 'a2', manager_id: 'a1' }, { id: 'b', manager_id: 'head' }, { id: 'b1', manager_id: 'b' }];
    expect(reportingChain(people, 'a')).toEqual(new Set(['a1', 'a2']));
    expect([...reportingChain(people, 'a2')]).toEqual([]);
    expect([...reportingChain([{ id: 'x', manager_id: 'y' }, { id: 'y', manager_id: 'x' }], 'x')]).toEqual(['y']);
  });
  it('reads the linked department ID from the saved setting only', () => {
    expect(linkedDepartmentId('{"id":"abc"}')).toBe('abc');
    expect(linkedDepartmentId({ id: 'abc' })).toBe('abc');
    expect(linkedDepartmentId('{}')).toBeNull();
    expect(linkedDepartmentId(undefined)).toBeNull();
  });
});

/** The department is deliberately not called "Social Media" and no position is called "Manager" where it leads people,
 * so a pass here cannot come from matching a name or a job title. */
const POSITIONS: Positions = [
  ['Studio Lead', null], ['Creative Coordinator', 'Studio Lead'], ['Second Coordinator', 'Studio Lead'],
  ['Maker', 'Creative Coordinator'], ['Asset Manager', 'Creative Coordinator'], ['Trainee', 'Second Coordinator'],
];

describe.skipIf(!socketPath)('Hostinger social permissions follow the HRMS department, designations and reporting line', () => {
  let pool: mysql.Pool, handler: (r: Request) => Promise<Response>;
  const origin = 'https://crm.example.invalid';
  const admin = randomUUID(), head = randomUUID(), leadA = randomUUID(), leadB = randomUUID(), a1 = randomUUID(), a2 = randomUUID(), a3 = randomUUID(), b1 = randomUUID(), decoy = randomUUID();
  const studio = randomUUID(), named = randomUUID();
  const tokens = new Map<string, string>();
  async function call(id: string, action: string, data?: unknown, headers: Record<string, string> = {}) {
    const cookie = `__Host-crm_session=${tokens.get(id)}`;
    const res = await handler(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin, cookie, ...headers }, body: JSON.stringify(data === undefined ? { action } : { action, data }) }));
    return { status: res.status, body: await res.json() };
  }
  const change = (id: string, data: unknown) => call(id, 'social-change', data, { 'x-crm-upload': 'social' });
  const work = (id: string, data: unknown) => call(id, 'social-work', data);
  const me = async (id: string) => { const { socialMedia, socialManager, socialHead } = (await call(id, 'me')).body.user; return { socialMedia, socialManager, socialHead }; };
  const titles = async (id: string) => (await call(id, 'social-board')).body.tasks.map((t: { title: string }) => t.title).toSorted();
  let taskA = '', taskB = '', ownA = '';

  beforeAll(async () => {
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('CREATE DATABASE social_hierarchy_test'); await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'social_hierarchy_test', multipleStatements: true, timezone: 'Z', dateStrings: true });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/all-additive-tables.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    await pool.execute("INSERT INTO departments (id,name,head_id) VALUES (?,'Content Studio',?),(?,'Social Media Marketing',NULL)", [studio, head, named]);
    const people: [string, string, string | null, string | null, string][] = [
      [admin, 'super_admin', null, null, 'Director'], [head, 'team_head', studio, null, 'Studio Lead'],
      [leadA, 'team_member', studio, head, 'Creative Coordinator'], [leadB, 'team_member', studio, head, 'Second Coordinator'],
      [a1, 'team_member', studio, leadA, 'Maker'], [a2, 'team_member', studio, leadA, 'Asset Manager'], [a3, 'team_member', studio, a1, 'Maker'],
      [b1, 'team_member', studio, leadB, 'Trainee'], [decoy, 'team_member', named, null, 'Social Media Manager'],
    ];
    for (const [id, role, dept, mgr, designation] of people) {
      await pool.execute('INSERT INTO profiles (id,email,full_name,phone,is_active,joined_on,department_id,manager_id,designation) VALUES (?,?,?,?,1,?,?,?,?)', [id, `${id}@example.invalid`, designation, '+919800000001', '2026-01-01', dept, mgr, designation]);
      await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)', [randomUUID(), id, role]);
      await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?,?,UTC_TIMESTAMP(6))', [id, `${id}@example.invalid`]);
      const s = createSession(); tokens.set(id, s.token); await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)', [s.tokenHash, id, s.expiresAt]);
    }
    await linkSocialHrms(pool, studio, POSITIONS);
    handler = createAccountHandler({ pool, origin, consumeRateLimit: async () => true });
  });
  afterAll(async () => { if (pool) { await pool.query('DROP DATABASE social_hierarchy_test'); await pool.end(); } });

  it('recognises the team by the linked HRMS department ID, never by a department name', async () => {
    // A department that is merely called "Social Media Marketing" is not the team.
    expect(await me(decoy)).toEqual({ socialMedia: false, socialManager: false, socialHead: false });
    expect((await call(decoy, 'social-board')).status).toBe(403);
    expect((await me(a1)).socialMedia).toBe(true);
    expect((await call(a1, 'social-board')).status).toBe(200);
    // Renaming the linked department changes nothing.
    await pool.execute("UPDATE departments SET name = 'Brand Room' WHERE id = ?", [studio]);
    expect((await me(a1)).socialMedia).toBe(true);
    expect((await call(a1, 'social-board')).status).toBe(200);
  });

  it('treats someone as a Manager only when other designations report to theirs, never by job title', async () => {
    expect(await me(leadA)).toEqual({ socialMedia: true, socialManager: true, socialHead: false });
    expect(await me(leadB)).toEqual({ socialMedia: true, socialManager: true, socialHead: false });
    // "Asset Manager" has nobody reporting to it: an employee, despite the title.
    expect(await me(a2)).toEqual({ socialMedia: true, socialManager: false, socialHead: false });
    expect((await call(a2, 'social-board')).body).toMatchObject({ canManage: false, isHead: false });
    expect((await call(a2, 'social-create', brief(a1, 'Refused'))).status).toBe(403);
    expect(await me(head)).toEqual({ socialMedia: true, socialManager: true, socialHead: true });
    expect(await me(admin)).toEqual({ socialMedia: true, socialManager: true, socialHead: true });
  });

  it('lets a Manager pick and assign only people in their own reporting line', async () => {
    expect(ids((await call(leadA, 'social-board')).body.people)).toEqual([leadA, a1, a2, a3].toSorted());
    expect(ids((await call(leadB, 'social-board')).body.people)).toEqual([leadB, b1].toSorted());
    expect(ids((await call(head, 'social-board')).body.people)).toEqual([head, leadA, leadB, a1, a2, a3, b1].toSorted());
    expect((await call(leadA, 'social-create', brief(b1, 'Outside the line'))).status).toBe(403);
    expect((await call(leadA, 'social-create', brief(leadB, 'Another manager'))).status).toBe(403);
    expect((await call(leadA, 'social-create', brief(a1, 'Shoot by outsider', { needsShoot: true, videographerId: b1 }))).status).toBe(403);
    // a3 reports to a1, who reports to this Manager: two levels down is still their line.
    const created = await call(leadA, 'social-create', brief(a3, 'Line A brief'));
    expect(created.status).toBe(201);
    taskA = created.body.id;
    taskB = (await call(leadB, 'social-create', brief(b1, 'Line B brief'))).body.id;
    ownA = (await call(head, 'social-create', brief(leadA, 'Manager own brief'))).body.id;
    expect((await call(leadA, 'social-create', brief(a1, 'Waits on line B', { blockedBy: taskB }))).status).toBe(403);
  });

  it('shows a Manager the tasks, files, activity and reports of their reporting line only', async () => {
    await change(b1, { id: taskB, action: 'start' });
    expect((await change(b1, { id: taskB, action: 'submit', delivered: 1, file: { name: 'b.png', mime: 'image/png', data: png } })).status).toBe(200);
    expect(await titles(leadA)).toEqual(['Line A brief', 'Manager own brief']);
    expect(await titles(leadB)).toEqual(['Line B brief']);
    expect(await titles(head)).toEqual(['Line A brief', 'Line B brief', 'Manager own brief']);
    expect(await titles(admin)).toEqual(['Line A brief', 'Line B brief', 'Manager own brief']);
    expect(await titles(a3)).toEqual(['Line A brief']);
    for (const action of ['social-detail', 'social-extras', 'social-publishing']) expect((await call(leadA, action, { id: taskB })).status).toBe(403);
    expect((await change(leadA, { id: taskB, action: 'review' })).status).toBe(403);
    // Their own work stays theirs to do, not theirs to review.
    expect((await change(leadA, { id: ownA, action: 'start' })).status).toBe(200);
    expect((await change(leadA, { id: ownA, action: 'submit', delivered: 1, file: { name: 'a.png', mime: 'image/png', data: png } })).status).toBe(200);
    expect((await change(leadA, { id: ownA, action: 'review' })).status).toBe(409);
    expect((await call(leadA, 'social-library')).body.files.map((f: { name: string }) => f.name)).toEqual(['a.png']);
    expect((await call(leadB, 'social-library')).body.files.map((f: { name: string }) => f.name)).toEqual(['b.png']);
    expect((await call(head, 'social-library')).body.files).toHaveLength(2);
    const fileB = (await call(leadB, 'social-library')).body.files[0].id;
    expect((await call(leadA, 'social-file', { id: fileB })).status).toBe(403);
    expect((await call(leadA, 'social-activity')).body.events.every((e: { taskId: string }) => e.taskId !== taskB)).toBe(true);
    expect(ids((await call(leadA, 'social-reports')).body.productivity)).toEqual([leadA, a3].toSorted());
    expect(ids((await call(leadB, 'social-reports')).body.productivity)).toEqual([b1]);
    expect(ids((await call(head, 'social-reports')).body.productivity)).toEqual([leadA, a3, b1].toSorted());
    // The Head reviews across both lines.
    expect((await change(head, { id: taskB, action: 'review' })).status).toBe(200);
  });

  it('limits targets and repeating briefs to the Manager\'s reporting line', async () => {
    expect((await work(leadA, { op: 'set-target', userId: b1, period: 'daily', units: 3 })).status).toBe(403);
    expect((await work(leadA, { op: 'set-target', userId: a1, period: 'daily', units: 3 })).status).toBe(200);
    expect((await work(leadB, { op: 'set-target', userId: b1, period: 'daily', units: 2 })).status).toBe(200);
    expect((await work(leadA, recurring(b1, 'Outside repeat'))).status).toBe(403);
    expect((await work(leadA, recurring(a2, 'Line A repeat'))).status).toBe(200);
    const repeatB = (await work(leadB, recurring(b1, 'Line B repeat'))).body.id;
    const planA = (await call(leadA, 'social-planning')).body;
    expect(planA.recurring.map((r: { title: string }) => r.title)).toEqual(['Line A repeat']);
    expect(planA.targets.map((t: { userId: string }) => t.userId)).toEqual([a1]);
    expect((await work(leadA, { op: 'set-recurring', recurringId: repeatB, active: false })).status).toBe(403);
    expect((await work(leadA, { op: 'delete-recurring', recurringId: repeatB })).status).toBe(403);
    const planHead = (await call(head, 'social-planning')).body;
    expect(planHead.recurring.map((r: { title: string }) => r.title).toSorted()).toEqual(['Line A repeat', 'Line B repeat']);
    expect(planHead.targets.map((t: { userId: string }) => t.userId).toSorted()).toEqual([a1, b1].toSorted());
    expect((await work(head, { op: 'set-recurring', recurringId: repeatB, active: false })).status).toBe(200);
  });

  it('follows HRMS when a person moves to another reporting head', async () => {
    await pool.execute('UPDATE profiles SET manager_id = ? WHERE id = ?', [leadB, a3]);
    expect(await titles(leadA)).toEqual(['Manager own brief']);
    expect(await titles(leadB)).toEqual(['Line A brief', 'Line B brief']);
    expect((await call(leadA, 'social-detail', { id: taskA })).status).toBe(403);
    await pool.execute('UPDATE profiles SET manager_id = ? WHERE id = ?', [a1, a3]);
  });

  it('opens the workspace to nobody but the Super Admin until a team is linked, and links one by pressing Set up once', async () => {
    await pool.execute("DELETE FROM app_settings WHERE `key` = 'social_department'");
    for (const id of [head, leadA, a1]) {
      expect((await me(id)).socialMedia).toBe(false);
      expect((await call(id, 'social-board')).status).toBe(403);
    }
    expect((await call(admin, 'social-board')).status).toBe(200);
    expect((await call(admin, 'social-team')).body).toMatchObject({ linked: false, ready: false, team: { name: 'Social Media Marketing' } });
    // An existing team from before the update is connected by its ID on the first press, and stays connected after a rename.
    expect((await call(admin, 'social-setup-team')).body).toMatchObject({ linked: true, ready: true, linkedNow: true });
    const [settings] = await pool.query<mysql.RowDataPacket[]>("SELECT value FROM app_settings WHERE `key` = 'social_department'");
    expect(linkedDepartmentId(settings[0]?.['value'])).toBe(named);
    expect((await me(decoy)).socialMedia).toBe(true);
    expect((await me(a1)).socialMedia).toBe(false);
    await pool.execute("UPDATE departments SET name = 'Growth' WHERE id = ?", [named]);
    expect((await call(admin, 'social-setup-team')).body).toMatchObject({ linked: true, linkedNow: false, created: [], team: { name: 'Growth' } });
    const [teams] = await pool.query<mysql.RowDataPacket[]>('SELECT COUNT(*) n FROM departments');
    expect(Number(teams[0]?.['n'])).toBe(2);
  });
});
