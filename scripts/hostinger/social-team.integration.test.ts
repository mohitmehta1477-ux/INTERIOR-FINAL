import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';

const socketPath = process.env.HOSTINGER_TEST_SOCKET;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from('creative')]).toString('base64');
const hours = (n: number) => new Date(Date.now() + n * 3600000).toISOString();
const brief = (assigneeId: string | undefined, title: string) => ({ title, category: 'marketing', priority: 'medium', assigneeId, instructions: 'Festival creative', startAt: hours(-1), deadline: hours(24), target: 1 });

describe.skipIf(!socketPath)('Hostinger social team: HR onboards the employees, Head and Manager track their work', () => {
  let pool: mysql.Pool, handler: (r: Request) => Promise<Response>;
  const origin = 'https://crm.example.invalid';
  const admin = randomUUID(), hr = randomUUID(), rep = randomUUID();
  const tokens = new Map<string, string>();
  const staff = new Map<string, string>();
  const who = (key: string) => staff.get(key) ?? '';
  const level = async (id: string) => { const { socialManager, socialHead } = (await call(id, 'me')).body.user; return { socialManager, socialHead }; };
  async function signIn(id: string) {
    const s = createSession(); tokens.set(id, s.token);
    await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)', [s.tokenHash, id, s.expiresAt]);
  }
  async function call(id: string, action: string, data?: unknown, headers: Record<string, string> = {}) {
    const cookie = `__Host-crm_session=${tokens.get(id)}`;
    const res = await handler(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin, cookie, ...headers }, body: JSON.stringify(data === undefined ? { action } : { action, data }) }));
    return { status: res.status, body: await res.json() };
  }
  const change = (id: string, data: unknown) => call(id, 'social-change', data, { 'x-crm-upload': 'social' });
  async function designation(title: string) {
    const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT id FROM designations WHERE title = ?', [title]);
    return String(rows[0]?.id);
  }
  async function person(id: string | undefined) {
    const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT p.manager_id,p.designation,d.name team,(SELECT GROUP_CONCAT(role) FROM user_roles r WHERE r.user_id=p.id) roles FROM profiles p LEFT JOIN departments d ON d.id=p.department_id WHERE p.id = ?', [id]);
    return rows[0];
  }
  /** HR adds one employee through the normal onboarding action, then that employee signs in. */
  async function onboard(key: string, title: string) {
    const created = await call(hr, 'create-employee', { email: `${key}@example.invalid`, password: 'synthetic-pass-1', fullName: title, phone: '+919800000011', personalPhone: '+919800000012', designationId: await designation(title) });
    expect(created.status).toBe(201);
    staff.set(key, created.body.userId);
    await signIn(created.body.userId);
  }

  beforeAll(async () => {
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('CREATE DATABASE social_team_test'); await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'social_team_test', multipleStatements: true, timezone: 'Z', dateStrings: true });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/all-additive-tables.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    for (const [id, role] of [[admin, 'super_admin'], [hr, 'hr_head'], [rep, 'sales_executive']] as const) {
      await pool.execute('INSERT INTO profiles (id,email,full_name,phone,is_active,joined_on) VALUES (?,?,?,?,1,?)', [id, `${id}@example.invalid`, role, '+919800000001', '2026-01-01']);
      await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)', [randomUUID(), id, role]);
      await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?,?,UTC_TIMESTAMP(6))', [id, `${id}@example.invalid`]);
      await signIn(id);
    }
    handler = createAccountHandler({ pool, origin, consumeRateLimit: async () => true });
  });
  afterAll(async () => { if (pool) { await pool.query('DROP DATABASE social_team_test'); await pool.end(); } });

  it('creates the team and its eight designations once, for HR Head or Super Admin only', async () => {
    expect((await call(rep, 'social-team')).status).toBe(403);
    expect((await call(rep, 'social-setup-team')).status).toBe(403);
    expect((await call(hr, 'social-team')).body).toMatchObject({ team: null, ready: false });
    const first = (await call(hr, 'social-setup-team')).body;
    expect(first.created).toEqual(['Social Media Head', 'Social Media Manager', 'Social Media Executive', 'Video Editor', 'Graphic Designer', 'Video Editor Intern', 'Graphic Design Intern', 'Videographer']);
    expect(first).toMatchObject({ ready: true, team: { name: 'Social Media', headAppointed: false, members: 0 } });
    expect((await call(admin, 'social-setup-team')).body.created).toEqual([]);
    const [counts] = await pool.query<mysql.RowDataPacket[]>("SELECT (SELECT COUNT(*) FROM departments) teams,(SELECT COUNT(*) FROM designations) designations,(SELECT COUNT(*) FROM profiles) people");
    expect(counts[0]).toMatchObject({ teams: 1, designations: 8, people: 3 });
  });

  it('places employees onboarded by HR in the team with the right access and reporting line', async () => {
    await onboard('head', 'Social Media Head');
    const [teams] = await pool.query<mysql.RowDataPacket[]>('SELECT id FROM departments');
    expect((await call(hr, 'save-department', { id: teams[0]?.id, head_id: who('head') })).status).toBe(200);
    await onboard('manager', 'Social Media Manager');
    await onboard('editor', 'Video Editor');
    await onboard('intern', 'Graphic Design Intern');
    expect(await person(who('head'))).toMatchObject({ team: 'Social Media', roles: 'team_head', manager_id: null });
    expect(await person(who('manager'))).toMatchObject({ team: 'Social Media', roles: 'team_member', manager_id: who('head') });
    expect(await person(who('editor'))).toMatchObject({ designation: 'Video Editor', roles: 'team_member', manager_id: who('manager') });
    expect(await person(who('intern'))).toMatchObject({ roles: 'team_member', manager_id: who('manager') });
    expect((await call(hr, 'social-team')).body.team).toMatchObject({ headAppointed: true, members: 4 });
    expect((await call(who('head'), 'social-board')).body).toMatchObject({ isHead: true, canManage: true });
    expect((await call(who('manager'), 'social-board')).body).toMatchObject({ isHead: false, canManage: true });
    expect((await call(who('editor'), 'social-board')).body).toMatchObject({ canManage: false });
  });

  it('lets the Head and the Manager track and review all team work, while each employee sees only their own', async () => {
    const head = who('head'), manager = who('manager'), editor = who('editor'), intern = who('intern');
    const byHead: string = (await call(head, 'social-create', brief(editor, 'Head brief'))).body.id;
    expect((await call(manager, 'social-create', brief(manager, 'Own brief'))).status).toBe(403);
    expect((await call(editor, 'social-create', brief(intern, 'Not allowed'))).status).toBe(403);
    expect((await call(manager, 'social-create', brief(intern, 'Manager brief'))).status).toBe(201);
    const titles = async (id: string) => (await call(id, 'social-board')).body.tasks.map((t: { title: string }) => t.title).toSorted();
    expect(await titles(head)).toEqual(['Head brief', 'Manager brief']);
    expect(await titles(manager)).toEqual(['Head brief', 'Manager brief']);
    expect(await titles(editor)).toEqual(['Head brief']);
    expect(await titles(intern)).toEqual(['Manager brief']);
    expect((await call(intern, 'social-detail', { id: byHead })).status).toBe(403);
    await change(editor, { id: byHead, action: 'start' });
    await change(editor, { id: byHead, action: 'submit', delivered: 1, file: { name: 'a.png', mime: 'image/png', data: png } });
    expect((await change(intern, { id: byHead, action: 'review' })).status).toBe(403);
    expect((await change(manager, { id: byHead, action: 'review' })).status).toBe(200);
    expect((await change(manager, { id: byHead, action: 'approve', quality: 4 })).status).toBe(200);
    const scores = (await call(manager, 'social-board')).body.employeePerformance.map((p: { id: string }) => p.id).toSorted();
    expect(scores).toEqual([editor, intern].toSorted());
  });

  it('shows the module only to people onboarded into the team and the Super Admin', async () => {
    const [teams] = await pool.query<mysql.RowDataPacket[]>('SELECT id FROM departments');
    const other = randomUUID(), outsider = randomUUID();
    await pool.execute('INSERT INTO departments (id,name) VALUES (?,?)', [other, 'Design']);
    await pool.execute('INSERT INTO profiles (id,email,full_name,phone,department_id,is_active,joined_on) VALUES (?,?,?,?,?,1,?)', [outsider, 'outsider@example.invalid', 'Designer', '+919800000021', other, '2026-01-01']);
    await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)', [randomUUID(), outsider, 'team_member']);
    await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?,?,UTC_TIMESTAMP(6))', [outsider, 'outsider@example.invalid']);
    await signIn(outsider);
    const sees = async (id: string) => (await call(id, 'me')).body.user.socialMedia;
    expect(await sees(who('editor'))).toBe(true);
    expect(await sees(who('manager'))).toBe(true);
    expect(await sees(admin)).toBe(true);
    for (const id of [outsider, hr, rep]) {
      expect(await sees(id)).toBe(false);
      expect((await call(id, 'social-board')).status).toBe(403);
    }
    // Moved out of the team: the module disappears for that person.
    await pool.execute('UPDATE profiles SET department_id = ? WHERE id = ?', [other, who('intern')]);
    expect(await sees(who('intern'))).toBe(false);
    expect((await call(who('intern'), 'social-board')).status).toBe(403);
    await pool.execute('UPDATE profiles SET department_id = ? WHERE id = ?', [teams[0]?.id, who('intern')]);
  });

  it('tells the menu who is an Employee, a Manager, the Head or the Super Admin', async () => {
    expect(await level(who('editor'))).toEqual({ socialManager: false, socialHead: false });
    expect(await level(who('intern'))).toEqual({ socialManager: false, socialHead: false });
    expect(await level(who('manager'))).toEqual({ socialManager: true, socialHead: false });
    expect(await level(who('head'))).toEqual({ socialManager: true, socialHead: true });
    expect(await level(admin)).toEqual({ socialManager: true, socialHead: true });
    expect(await level(rep)).toEqual({ socialManager: false, socialHead: false });
  });

  it('never lets a Manager review their own work', async () => {
    const head = who('head'), manager = who('manager');
    const id: string = (await call(head, 'social-create', brief(manager, 'Manager task'))).body.id;
    await change(manager, { id, action: 'start' });
    await change(manager, { id, action: 'submit', delivered: 1, file: { name: 'b.png', mime: 'image/png', data: png } });
    expect((await change(manager, { id, action: 'review' })).status).toBe(409);
    expect((await change(head, { id, action: 'review' })).status).toBe(200);
  });

  it('gives work to someone holding a new position HR added to the team with the form\'s default role', async () => {
    const [teams] = await pool.query<mysql.RowDataPacket[]>("SELECT department_id id FROM designations WHERE title = 'Social Media Manager'");
    await pool.execute('INSERT INTO designations (id,title,department_id,is_head,reports_to_designation_id,default_role) VALUES (?,?,?,0,?,?)', [randomUUID(), 'Content Executive', teams[0]?.id, await designation('Social Media Manager'), 'sales_executive']);
    await onboard('content', 'Content Executive');
    await onboard('executive', 'Social Media Executive');
    for (const key of ['content', 'executive']) {
      expect(await person(who(key))).toMatchObject({ team: 'Social Media', roles: 'team_member', manager_id: who('manager') });
      const board = (await call(who('manager'), 'social-board')).body;
      expect(board.people.map((p: { id: string }) => p.id)).toContain(who(key));
      expect((await call(who('manager'), 'social-create', { ...brief(who(key), `Work for ${key}`), category: 'marketing' })).status).toBe(201);
    }
  });
});
