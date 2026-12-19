import {createHmac} from "node:crypto";
import {receive,remindInbox} from "../../deploy/hostinger/mysql/studio-inbox.mjs";
import {metaCreateCampaign} from "../../deploy/hostinger/mysql/ads-platforms.mjs";
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';
import { linkSocialHrms } from './social-hrms';

const socketPath = process.env['HOSTINGER_TEST_SOCKET'];
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from('creative')]);
const hours = (n: number) => new Date(Date.now() + n * 3600000).toISOString();
type Row = mysql.RowDataPacket;

describe.skipIf(!socketPath)('Super Admin data management and HRMS payroll on isolated MySQL', () => {
  let pool: mysql.Pool, handler: (r: Request) => Promise<Response>;
  const origin = 'https://crm.example.invalid';
  const admin = randomUUID(), head = randomUUID(), manager = randomUUID(), editor = randomUUID(), hrHead = randomUUID(), hrExec = randomUUID();
  const social = randomUUID();
  const tokens = new Map<string, string>();
  async function call(id: string, action: string, data?: unknown, headers: Record<string, string> = {}) {
    const res = await handler(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin, cookie: `__Host-crm_session=${tokens.get(id)}`, ...headers }, body: JSON.stringify(data === undefined ? { action } : { action, data }) }));
    return { status: res.status, body: await res.json() };
  }
  const change = (id: string, data: unknown) => call(id, 'social-change', data, { 'x-crm-upload': 'social' });
  const count = async (sql: string, values: unknown[] = []) => { const [rows] = await pool.query<Row[]>(sql, values); return Number(rows[0]?.['n']); };
  async function newTask(title: string, over: Record<string, unknown> = {}) {
    const made = await call(manager, 'social-create', { title, category: 'social_media', priority: 'medium', assigneeId: editor, instructions: 'Test brief', startAt: hours(-1), deadline: hours(48), target: 2, ...over });
    expect(made.status).toBe(201);
    return String(made.body.id);
  }
  async function approved(title: string) {
    const id = await newTask(title);
    expect((await change(editor, { id, action: 'start' })).status).toBe(200);
    expect((await change(editor, { id, action: 'submit', delivered: 2, file: { name: 'a.png', mime: 'image/png', data: png.toString('base64') } })).status).toBe(200);
    expect((await change(manager, { id, action: 'review' })).status).toBe(200);
    expect((await change(manager, { id, action: 'approve', quality: 5 })).status).toBe(200);
    return id;
  }

  beforeAll(async () => {
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('DROP DATABASE IF EXISTS manage_test; CREATE DATABASE manage_test'); await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'manage_test', multipleStatements: true, timezone: 'Z', dateStrings: true });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/all-additive-tables.sql', 'mysql/all-additive-tables.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    await pool.execute("INSERT INTO departments (id,name,head_id) VALUES (?,'Social Media',?)", [social, head]);
    const people: [string, string, string | null, string | null, string][] = [
      [admin, 'super_admin', null, null, 'Director'], [head, 'team_head', social, null, 'Social Media Head'], [manager, 'team_member', social, head, 'Social Media Manager'],
      [editor, 'team_member', social, manager, 'Video Editor'], [hrHead, 'hr_head', null, null, 'HR Head'], [hrExec, 'hr_executive', null, null, 'HR Executive'],
    ];
    for (const [id, role, dept, mgr, designation] of people) {
      await pool.execute('INSERT INTO profiles (id,email,full_name,phone,is_active,joined_on,department_id,manager_id,designation,employee_code) VALUES (?,?,?,?,1,?,?,?,?,?)', [id, `${id}@example.invalid`, designation, '+919800000001', '2026-01-01', dept, mgr, designation, `E-${id.slice(0, 4)}`]);
      await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)', [randomUUID(), id, role]);
      await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?,?,UTC_TIMESTAMP(6))', [id, `${id}@example.invalid`]);
      const s = createSession(); tokens.set(id, s.token); await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)', [s.tokenHash, id, s.expiresAt]);
    }
    await linkSocialHrms(pool, social);
    handler = createAccountHandler({ pool, origin, consumeRateLimit: async () => true });
  });
  afterAll(async () => { if (pool) { await pool.query('DROP DATABASE manage_test'); await pool.end(); } });

  it('opens data management for the Super Admin only and needs the typed confirmation', async () => {
    const id = await newTask('Demo reel');
    for (const person of [head, manager, editor]) {
      expect((await call(person, 'social-admin-data', {})).status).toBe(403);
      expect((await call(person, 'social-admin-delete-tasks', { ids: [id], confirm: 'DELETE' })).status).toBe(403);
    }
    expect((await call(admin, 'social-admin-delete-tasks', { ids: [id] })).status).toBe(400);
    expect((await call(admin, 'social-admin-delete-tasks', { ids: [id], confirm: 'yes' })).status).toBe(400);
    expect(await count('SELECT COUNT(*) n FROM hostinger_social_tasks WHERE id = ?', [id])).toBe(1);
    expect((await call(admin, 'social-admin-data', {})).body.tasks.map((t: { id: string }) => t.id)).toContain(id);
  });

  it('removes tasks in bulk with everything that hangs off them, writes an audit entry and updates targets and reports', async () => {
    const [before] = await pool.query<Row[]>('SELECT id FROM hostinger_social_tasks');
    await call(admin, 'social-admin-delete-tasks', { ids: before.map((r) => String(r['id'])), confirm: 'DELETE' });
    const keep = await approved('Real campaign reel'), wrong = await approved('Test reel'), draft = await newTask('Test brief only');
    await pool.execute("INSERT INTO hostinger_social_publications (id,task_id,platform,published_at,url,status) VALUES (?,?,'facebook',UTC_TIMESTAMP(6),'https://facebook.com/p/1','published')", [randomUUID(), wrong]);
    const month = (await call(manager, 'social-monthly', {})).body;
    expect(month.targets.work).toEqual({ assigned: 6, completed: 4, remaining: 2 });
    expect(month.targets.publishing).toEqual({ assigned: 1, published: 1, remaining: 0 });
    const done = await call(admin, 'social-admin-delete-tasks', { ids: [wrong, draft, randomUUID()], confirm: 'DELETE' });
    expect(done.body.deleted.toSorted()).toEqual([wrong, draft].toSorted());
    expect(done.body.refused).toEqual([expect.objectContaining({ reason: 'record-not-found' })]);
    for (const table of ['hostinger_social_events', 'hostinger_social_files', 'hostinger_social_publications', 'hostinger_social_task_extras', 'hostinger_social_time_entries']) expect(await count(`SELECT COUNT(*) n FROM ${table} WHERE task_id IN (?,?)`, [wrong, draft])).toBe(0);
    // The other task and its file are untouched, and so is every employee account.
    expect(await count('SELECT COUNT(*) n FROM hostinger_social_files WHERE task_id = ?', [keep])).toBe(1);
    expect(await count('SELECT COUNT(*) n FROM profiles')).toBe(6);
    const after = (await call(manager, 'social-monthly', {})).body;
    expect(after.totals.total).toBe(1);
    expect(after.targets.work).toEqual({ assigned: 2, completed: 2, remaining: 0 });
    expect(after.targets.publishing).toEqual({ assigned: 0, published: 0, remaining: 0 });
    expect((await call(manager, 'social-board')).body.tasks.map((t: { id: string }) => t.id)).toEqual([keep]);
    const [log] = await pool.query<Row[]>("SELECT actor_id,entity_label,new_value FROM audit_logs WHERE entity_type='social_task' AND entity_id = ?", [wrong]);
    expect(log[0]).toMatchObject({ actor_id: admin, entity_label: 'Test reel' });
    expect(JSON.parse(String(log[0]?.['new_value']))).toMatchObject({ posts: ['facebook:published'], files: 1, livePostsUntouched: true });
  });

  it('refuses a task whose post is waiting or whose campaign is running, and removes it once that is stopped', async () => {
    const queued = await approved('Queued post'), ad = await newTask('Ad test', { category: 'marketing', workType: 'ad_campaign' });
    const [files] = await pool.query<Row[]>('SELECT id FROM hostinger_social_files WHERE task_id = ?', [queued]);
    const job = randomUUID();
    await pool.execute("INSERT INTO hostinger_social_publish_jobs (id,task_id,platform,file_id,caption,title,run_at,status,created_by) VALUES (?,?,'facebook',?,'Hello','',UTC_TIMESTAMP(6),'pending',?)", [job, queued, files[0]?.['id'], manager]);
    const campaign = randomUUID(), lead = randomUUID();
    await pool.execute("INSERT INTO hostinger_ads_campaigns (id,task_id,code,provider,name,status,details,created_by) VALUES (?,?,'atest1','meta','Test campaign','active','{}',?)", [campaign, ad, editor]);
    await pool.execute("INSERT INTO hostinger_ads_leads (lead_id,campaign_id,provider,external_id) VALUES (?,?,'meta','L1')", [lead, campaign]);
    await pool.execute("INSERT INTO leads (id,lead_code,user_id,assigned_to,name,project_type,status,source) VALUES (?,'IHE-TEST',?,?,'Asha','other','follow_up','Meta Ads · Test campaign')", [lead, admin, admin]);
    const listed = (await call(admin, 'social-admin-data', {})).body.tasks;
    expect(listed.find((t: { id: string }) => t.id === queued).block).toBe('publishing-in-progress');
    expect(listed.find((t: { id: string }) => t.id === ad).block).toBe('campaign-running');
    const first = await call(admin, 'social-admin-delete-tasks', { ids: [queued, ad], confirm: 'DELETE' });
    expect(first.body.deleted).toEqual([]);
    expect(first.body.refused.map((r: { reason: string }) => r.reason).toSorted()).toEqual(['campaign-running', 'publishing-in-progress']);
    expect(await count('SELECT COUNT(*) n FROM hostinger_social_tasks WHERE id IN (?,?)', [queued, ad])).toBe(2);
    await pool.execute("UPDATE hostinger_social_publish_jobs SET status='cancelled' WHERE id = ?", [job]);
    await pool.execute("UPDATE hostinger_ads_campaigns SET status='paused' WHERE id = ?", [campaign]);
    await pool.execute("UPDATE hostinger_ads_campaigns SET external=? WHERE id=?", [JSON.stringify({accountId:'acct',campaignId:'cmp'}),campaign]);
    const second = await call(admin, 'social-admin-delete-tasks', { ids: [queued, ad], confirm: 'DELETE' });
    expect(second.body.deleted.toSorted()).toEqual([queued, ad].toSorted());
    expect(await count('SELECT COUNT(*) n FROM hostinger_ads_campaigns WHERE id = ?', [campaign])).toBe(0);
    expect(await count('SELECT COUNT(*) n FROM hostinger_social_publish_jobs WHERE id = ?', [job])).toBe(0);
    expect(await count("SELECT COUNT(*) n FROM hostinger_ads_exclusions WHERE provider='meta' AND account_id='acct' AND external_id='cmp'")).toBe(1);
    expect(await count("SELECT COUNT(*) n FROM hostinger_ads_leads WHERE external_id='L1'")).toBe(1);
    // The Lead Desk lead the campaign brought in stays.
    expect(await count('SELECT COUNT(*) n FROM leads WHERE id = ?', [lead])).toBe(1);
  });

  it('removes wrong publishing records and unwanted media in bulk, leaving the task itself', async () => {
    const id = await approved('Posted twice');
    await pool.execute("INSERT INTO hostinger_social_publications (id,task_id,platform,published_at,url,status) VALUES (?,?,'facebook',UTC_TIMESTAMP(6),'https://facebook.com/p/2','published'),(?,?,'instagram',UTC_TIMESTAMP(6),'https://instagram.com/p/2','published')", [randomUUID(), id, randomUUID(), id]);
    await pool.execute("UPDATE hostinger_social_tasks SET status='published' WHERE id = ?", [id]);
    expect((await call(manager, 'social-admin-delete-publications', { items: [{ taskId: id, platform: 'facebook' }], confirm: 'DELETE' })).status).toBe(403);
    const gone = await call(admin, 'social-admin-delete-publications', { items: [{ taskId: id, platform: 'facebook' }, { taskId: id, platform: 'youtube' }], confirm: 'DELETE' });
    expect(gone.body.deleted).toEqual([`${id}:facebook`]);
    expect(gone.body.refused).toEqual([{ id: `${id}:youtube`, reason: 'record-not-found' }]);
    expect(await count("SELECT COUNT(*) n FROM hostinger_social_publications WHERE task_id = ?", [id])).toBe(1);
    const [files] = await pool.query<Row[]>('SELECT id FROM hostinger_social_files WHERE task_id = ?', [id]);
    const media = await call(admin, 'social-admin-delete-files', { ids: [String(files[0]?.['id'])], confirm: 'DELETE' });
    expect(media.body.deleted).toHaveLength(1);
    expect(await count('SELECT COUNT(*) n FROM hostinger_social_files WHERE task_id = ?', [id])).toBe(0);
    expect(await count('SELECT COUNT(*) n FROM hostinger_social_tasks WHERE id = ?', [id])).toBe(1);
    expect(await count("SELECT COUNT(*) n FROM audit_logs WHERE entity_type IN ('social_publication','social_file') AND actor_id = ?", [admin])).toBe(2);
  });

  it('lets only the HR Head change shift timings and policy, and shows everyone their shift', async () => {
    const policy = { shifts: [{ id: 'day', name: 'Day shift', start: '09:30', end: '18:30', graceMinutes: 10 }], weekOffs: [0], leaveAllowance: { casual: 12, sick: 6, earned: 15, comp_off: 0 }, leaveYearStartMonth: 1, lateRule: { every: 1, deductDays: 0.5 } };
    expect((await call(hrExec, 'save-hr-policy', policy)).status).toBe(403);
    expect((await call(editor, 'save-hr-policy', policy)).status).toBe(403);
    expect((await call(hrHead, 'save-hr-policy', { ...policy, shifts: [{ ...policy.shifts[0], start: '9:30' }] })).status).toBe(400);
    expect((await call(hrHead, 'save-hr-policy', policy)).status).toBe(200);
    expect((await call(editor, 'hr-policy')).body).toMatchObject({ canEdit: false, myShift: { id: 'day', start: '09:30' } });
  });

  it('keeps leave balances, refuses leave beyond the balance and puts approved leave into attendance', async () => {
    await pool.execute("INSERT INTO holidays (id,holiday_date,title) VALUES (?, '2026-11-10', 'Festival')", [randomUUID()]);
    expect((await call(editor, 'apply-leave', { leave_type: 'casual', start_date: '2026-11-20', end_date: '2026-11-22', reason: null })).status).toBe(201);
    const leave = (await call(editor, 'leaves')).body.leaves[0];
    // Sunday 22 costs no leave: two days are waiting.
    expect((await call(editor, 'leave-balances', { on: '2026-11-01' })).body.balances.find((b: { type: string }) => b.type === 'casual')).toEqual({ type: 'casual', allowed: 12, used: 0, pending: 2, left: 12 });
    expect((await call(editor, 'apply-leave', { leave_type: 'casual', start_date: '2026-12-01', end_date: '2026-12-14', reason: null })).status).toBe(409);
    expect((await call(editor, 'apply-leave', { leave_type: 'unpaid', start_date: '2026-12-01', end_date: '2026-12-14', reason: null })).status).toBe(201);
    expect((await call(hrExec, 'leave-balances', { userId: editor, on: '2026-11-01' })).status).toBe(200);
    expect((await call(editor, 'leave-balances', { userId: manager })).status).toBe(403);
    expect((await call(manager, 'decide-leave', { id: leave.id, status: 'approved', note: null })).status).toBe(200);
    const sheet = (await call(editor, 'attendance', { month: '2026-11-01' })).body.attendance;
    expect(sheet.map((r: { work_date: string; status: string }) => [r.work_date, r.status]).toSorted()).toEqual([['2026-11-20', 'leave'], ['2026-11-21', 'leave']]);
    expect((await call(editor, 'leave-balances', { on: '2026-11-01' })).body.balances.find((b: { type: string }) => b.type === 'casual')).toMatchObject({ used: 2, pending: 0, left: 10 });
    // Taking the approval back takes the marks back too.
    expect((await call(manager, 'decide-leave', { id: leave.id, status: 'rejected', note: null })).status).toBe(200);
    expect((await call(editor, 'attendance', { month: '2026-11-01' })).body.attendance).toHaveLength(0);
    expect((await call(manager, 'decide-leave', { id: leave.id, status: 'approved', note: null })).status).toBe(200);
  });

  it('changes attendance through a correction request only after someone else approves it, and marks late arrivals', async () => {
    for (const [date, checkIn] of [['2026-11-02', '09:30'], ['2026-11-03', '09:30'], ['2026-11-04', '09:30'], ['2026-11-05', '09:30'], ['2026-11-06', '09:30'], ['2026-11-09', '10:15']])
      expect((await call(hrExec, 'mark-attendance', { user_id: editor, work_date: date, status: 'present', check_in: checkIn, check_out: '18:30', notes: null })).status).toBe(200);
    const asked = await call(editor, 'request-attendance-correction', { work_date: '2026-11-12', status: 'present', check_in: '09:40', check_out: '18:30', reason: 'Biometric device was down' });
    expect(asked.status).toBe(201);
    expect((await call(editor, 'request-attendance-correction', { work_date: '2026-11-12', status: 'present', reason: 'Again please' })).status).toBe(409);
    expect((await call(editor, 'request-attendance-correction', { work_date: '2099-01-01', status: 'present', reason: 'Future day' })).status).toBe(400);
    expect((await call(editor, 'decide-attendance-correction', { id: asked.body.id, status: 'approved', note: null })).status).toBe(403);
    expect((await call(editor, 'attendance', { month: '2026-11-01' })).body.attendance.some((r: { work_date: string }) => r.work_date === '2026-11-12')).toBe(false);
    expect((await call(manager, 'decide-attendance-correction', { id: asked.body.id, status: 'approved', note: 'Checked with reception' })).status).toBe(200);
    expect((await call(manager, 'decide-attendance-correction', { id: asked.body.id, status: 'rejected', note: null })).status).toBe(409);
    const sheet = (await call(editor, 'attendance', { month: '2026-11-01' })).body.attendance;
    expect(sheet.find((r: { work_date: string }) => r.work_date === '2026-11-12')).toMatchObject({ status: 'present', check_in: '09:40', late: false });
    expect(sheet.find((r: { work_date: string }) => r.work_date === '2026-11-09')).toMatchObject({ late: true });
    expect(await count("SELECT COUNT(*) n FROM audit_logs WHERE entity_type='attendance' AND action='correction'")).toBe(1);
  });

  it('works payroll out from approved attendance and a reusable structure, and only the HR Head finalises it', async () => {
    const structure = { name: 'Standard staff', earnings: [{ label: 'BASIC', kind: 'percent', value: 50 }, { label: 'HRA', kind: 'percent', value: 20 }], deductions: [{ label: 'PF', kind: 'percent_basic', value: 12 }, { label: 'Professional Tax', kind: 'fixed', value: 200 }] };
    for (const person of [manager, head, editor]) {
      expect((await call(person, 'save-salary-structure', structure)).status).toBe(403);
      expect((await call(person, 'salary-structures')).status).toBe(403);
      expect((await call(person, 'employee-pay')).status).toBe(403);
      expect((await call(person, 'payroll-preview', { month: '2026-11-01' })).status).toBe(403);
    }
    expect((await call(hrExec, 'save-salary-structure', { ...structure, earnings: [{ label: 'BASIC', kind: 'percent', value: 120 }] })).status).toBe(400);
    const saved = await call(hrExec, 'save-salary-structure', structure);
    expect(saved.status).toBe(200);
    expect((await call(hrExec, 'save-salary-structure', structure)).status).toBe(409);
    expect((await call(hrExec, 'save-employee-pay', { user_id: editor, structure_id: saved.body.id, monthly_gross: 30000, shift_id: 'day' })).status).toBe(200);
    expect((await call(hrExec, 'delete-salary-structure', { id: saved.body.id })).status).toBe(403);
    expect((await call(hrHead, 'delete-salary-structure', { id: saved.body.id })).status).toBe(409);
    // Nothing is payable for unapproved attendance: only the approved leave, the holiday and the week-offs count.
    const early = (await call(hrExec, 'payroll-preview', { month: '2026-11-01' })).body.rows.find((r: { userId: string }) => r.userId === editor);
    expect(early.days).toMatchObject({ present: 0, paidLeave: 2, holidays: 1, weekOffs: 5, paidDays: 8 });
    expect(early.unapprovedDays).toBe(9);
    expect((await call(hrExec, 'approve-attendance', { userId: editor, month: '2026-11-01' })).status).toBe(200);
    const row = (await call(hrExec, 'payroll-preview', { month: '2026-11-01' })).body.rows.find((r: { userId: string }) => r.userId === editor);
    // 7 present + 2 leave + 1 holiday + 5 week-offs = 15, less half a day for the one late arrival.
    expect(row.days).toMatchObject({ daysInMonth: 30, present: 7, paidLeave: 2, holidays: 1, weekOffs: 5, lates: 1, lateDeduction: 0.5, paidDays: 14.5, lossOfPayDays: 15.5 });
    expect(row.pay).toMatchObject({ gross: 14500, deductions: 1070, net: 13430 });
    const run = await call(hrExec, 'run-payroll', { month: '2026-11-01', userIds: [editor, manager] });
    expect(run.body.saved).toEqual([editor]);
    expect(run.body.skipped).toEqual([expect.objectContaining({ userId: manager })]);
    const slip = (await call(hrExec, 'salary-slips', { month: '2026-11-01' })).body.slips[0];
    expect(slip).toMatchObject({ user_id: editor, status: 'draft', basic: 7250, hra: 2900, allowances: 4350, deductions: 1070, days_paid: 14.5 });
    expect(slip.details.earnings).toEqual([{ label: 'BASIC', amount: 7250 }, { label: 'HRA', amount: 2900 }, { label: 'Special Allowance', amount: 4350 }]);
    // The review: an HR Executive cannot close the month, the HR Head can, and a closed slip is never rewritten.
    expect((await call(hrExec, 'finalise-salary-slips', { ids: [slip.id] })).status).toBe(403);
    expect((await call(hrHead, 'finalise-salary-slips', { ids: [slip.id] })).body).toEqual({ finalised: 1 });
    expect((await call(hrExec, 'run-payroll', { month: '2026-11-01', userIds: [editor] })).body.skipped).toEqual([expect.objectContaining({ reason: 'The slip is already finalised.' })]);
    expect((await call(hrExec, 'delete-salary-slip', { id: slip.id })).status).toBe(409);
    expect((await call(admin, 'delete-salary-slip', { id: slip.id })).status).toBe(409);
    expect((await call(hrHead, 'mark-attendance', { user_id: editor, work_date: '2026-11-04', status: 'present' })).status).toBe(409);
    expect((await call(editor, 'request-attendance-correction', { work_date: '2026-11-04', status: 'present', reason:'Missed punch' })).status).toBe(409);
    expect((await call(hrHead, 'save-holiday', { holiday_date: '2026-11-11', title: 'Closed period' })).status).toBe(409);
    // Confidential: the employee's Manager and Head see no slip; the employee sees their own once HR shares it.
    for (const person of [manager, head, editor]) expect((await call(person, 'salary-slips', { month: '2026-11-01' })).body.slips).toHaveLength(0);
    expect((await call(hrExec, 'set-hr-share', { kind: 'salary', id: slip.id, shared: true })).status).toBe(200);
    expect((await call(editor, 'salary-slips', { month: '2026-11-01' })).body.slips).toHaveLength(1);
    expect((await call(manager, 'salary-slips', { month: '2026-11-01' })).body.slips).toHaveLength(0);
    // The audit log records that pay was set up, never the amount.
    const [log] = await pool.query<Row[]>("SELECT new_value FROM audit_logs WHERE entity_type='employee_pay'");
    expect(String(log[0]?.['new_value'])).not.toContain('30000');
  });

  it('removes HR records in bulk for the Super Admin only, with typed confirmation, dependency checks and an audit entry', async () => {
    type Rec = { id: string; title: string; block: string | null };
    const list = async (kind: string, month?: string): Promise<Rec[]> => (await call(admin, 'hr-admin-data', month ? { kind, month } : { kind })).body.records;
    for (const person of [hrHead, hrExec, head]) {
      expect((await call(person, 'hr-admin-data', { kind: 'attendance', month: '2026-11' })).status).toBe(403);
      expect((await call(person, 'hr-admin-delete', { kind: 'holidays', ids: [randomUUID()], confirm: 'DELETE' })).status).toBe(403);
    }
    const days = await list('attendance', '2026-11');
    expect(days.length).toBeGreaterThan(0);
    expect((await call(admin, 'hr-admin-delete', { kind: 'attendance', ids: [days[0]?.id] })).status).toBe(400);
    expect((await call(admin, 'hr-admin-delete', { kind: 'attendance', ids: [days[0]?.id], confirm: 'delete' })).status).toBe(400);
    // The month is closed by a finalised slip: its attendance, its holiday and the slip itself all stay.
    expect(days.every((d) => d.block === 'payroll-closed')).toBe(true);
    const before = await count('SELECT COUNT(*) n FROM attendance');
    const held = await call(admin, 'hr-admin-delete', { kind: 'attendance', ids: days.map((d) => d.id), confirm: 'DELETE' });
    expect(held.body.deleted).toEqual([]);
    expect(held.body.refused).toHaveLength(days.length);
    expect(await count('SELECT COUNT(*) n FROM attendance')).toBe(before);
    const holidays = await list('holidays', '2026-11');
    expect((await call(admin, 'hr-admin-delete', { kind: 'holidays', ids: holidays.map((h) => h.id), confirm: 'DELETE' })).body.refused[0]).toMatchObject({ reason: 'payroll-closed' });
    const slips = await list('salary_slips', '2026-11');
    expect(slips).toEqual([expect.objectContaining({ block: 'slip-closed' })]);
    expect((await call(admin, 'hr-admin-delete', { kind: 'salary_slips', ids: [slips[0]?.id], confirm: 'DELETE' })).body).toMatchObject({ deleted: [], refused: [{ reason: 'slip-closed' }] });
    // Records nothing depends on go at once, each with an audit entry; one that is already gone is reported, not an error.
    const stray = randomUUID(), review = randomUUID();
    await pool.execute("INSERT INTO attendance (id,user_id,work_date,status) VALUES (?,?,'2026-10-05','present')", [stray, manager]);
    await pool.execute("INSERT INTO performance_reviews (id,user_id,period_month,rating,reviewer_id) VALUES (?,?,'2026-10-01',4,?)", [review, manager, head]);
    expect((await call(admin, 'hr-admin-delete', { kind: 'attendance', ids: [stray, randomUUID()], confirm: 'DELETE' })).body).toMatchObject({ deleted: [stray], refused: [{ reason: 'record-not-found' }] });
    expect((await call(admin, 'hr-admin-delete', { kind: 'reviews', ids: [review], confirm: 'DELETE' })).body.deleted).toEqual([review]);
    expect(await count("SELECT COUNT(*) n FROM audit_logs WHERE action='delete' AND actor_id = ? AND ((entity_type='hr_attendance' AND entity_id = ?) OR (entity_type='hr_reviews' AND entity_id = ?))", [admin, stray, review])).toBe(2);
    // Once the HR Head reopens the slip as a draft it can go, with its shared copy and its rows.
    await pool.execute("UPDATE salary_slips SET status='draft' WHERE id = ?", [slips[0]?.id]);
    expect((await call(admin, 'hr-admin-delete', { kind: 'salary_slips', ids: [slips[0]?.id], confirm: 'DELETE' })).body.deleted).toEqual([slips[0]?.id]);
    expect(await count('SELECT COUNT(*) n FROM hostinger_salary_details WHERE slip_id = ?', [slips[0]?.id])).toBe(0);
    expect(await count("SELECT COUNT(*) n FROM hostinger_hr_shares WHERE kind='salary' AND record_id = ?", [slips[0]?.id])).toBe(0);
    // A day that belongs to an approved leave stays until the leave itself is removed.
    const open = await list('attendance', '2026-11');
    const leaveDays = open.filter((d) => d.block === 'leave-approved');
    expect(leaveDays).toHaveLength(2);
    expect(open.filter((d) => d.block === null).length).toBe(open.length - 2);
    const leaves = (await list('leaves')).filter((l) => l.title.includes('2026-11'));
    expect((await call(admin, 'hr-admin-delete', { kind: 'leaves', ids: leaves.map((l) => l.id), confirm: 'DELETE' })).body.refused).toEqual([]);
    expect((await call(admin, 'hr-admin-delete', { kind: 'attendance', ids: leaveDays.map((d) => d.id), confirm: 'DELETE' })).body.refused).toEqual([]);
    // Employees and their pay set-up are never touched.
    expect(await count('SELECT COUNT(*) n FROM profiles')).toBe(6);
    expect(await count('SELECT COUNT(*) n FROM hostinger_employee_pay')).toBeGreaterThan(0);
  });
 const studio=(user:string,data:unknown)=>call(user,'social-studio',data);
 it('restricts recovery, restores the approved task with media exactly once',async()=>{
  const id=await approved('Studio restore');
  expect((await call(admin,'social-admin-delete-tasks',{ids:[id],confirm:'DELETE'})).body.deleted).toEqual([id]);
  expect((await studio(manager,{op:'bin'})).status).toBe(403);
  const item=(await studio(admin,{op:'bin'})).body.items.find((r:{label:string})=>r.label==='Studio restore');
  expect((await studio(admin,{op:'restore',id:item.id})).status).toBe(200);
  expect(await count('SELECT COUNT(*) n FROM hostinger_social_files WHERE task_id=? AND bytes=?',[id,png])).toBe(1);
  expect((await studio(admin,{op:'restore',id:item.id})).status).not.toBe(200);
 });
 it('keeps health private and reports scoped',async()=>{
  expect((await studio(admin,{op:'health'})).status).toBe(200);
  expect((await studio(manager,{op:'health'})).status).toBe(403);
  for(const op of ['quality','destinations']){
   expect((await studio(manager,{op})).status).toBe(200);
   expect((await studio(editor,{op})).status).toBe(403);
  }
  expect((await studio(editor,{op:'plan',points:'Tall wardrobe'})).body.week).toHaveLength(7);
  expect((await call(manager,'social-growth',{op:'digest',frequency:'monthly'})).status).toBe(200);
 });
 it('accepts signed messages once, restricts assignment and deduplicates reminders',async()=>{
  const env={SOCIAL_WEBHOOK_VERIFY_TOKEN:'test',SOCIAL_WEBHOOK_SECRET:'fake',WHATSAPP_PHONE_ID:'123',WHATSAPP_TOKEN:'dummy'};
  const body=JSON.stringify({object:'whatsapp_business_account',entry:[{changes:[{value:{metadata:{phone_number_id:'123'},messages:[{timestamp:Math.floor(Date.now()/1000)-3600,id:'a',from:'345',text:{body:'Hello'}}]}}]}]});
  const req=(key:string)=>new Request(origin,{method:'POST',body,headers:{'x-hub-signature-256':'sha256='+createHmac('sha256',key).update(body).digest('hex')}});
  expect((await receive(pool,req('bad'),env)).status).toBe(403);
  for(let i=0;i<2;i++)expect((await receive(pool,req('fake'),env)).status).toBe(200);
  const id=(await studio(head,{op:'threads'})).body.items[0].id;
  expect((await studio(editor,{op:'history',id})).status).toBe(403);
  expect((await studio(head,{op:'assign',id,owner:editor})).status).toBe(200);
  expect((await studio(manager,{op:'history',id})).body.items).toHaveLength(1);
  await remindInbox(pool);await remindInbox(pool);
  expect(await count("SELECT COUNT(*) n FROM notifications WHERE title='Unanswered whatsapp message'")).toBe(1);
 });
 it('splits approved Meta spend without increasing the total',async()=>{
  const amounts:number[]=[];
  const send=async(url:string,init:{body:URLSearchParams})=>{
   if(url.endsWith('/adsets'))amounts.push(Number(init.body.get('daily_budget')));
   return Response.json({id:'123',images:{a:{hash:'a'}}});
  };
  await metaCreateCampaign(send,{token:'fake',accountId:'1',currency:'INR'},{dailyBudget:101,locations:[],specialCategory:'none',advanced:{audiences:'12',secondAudience:'34',secondPercent:40,variant:'B'}},{},async()=>{},async()=>'sample');
  expect(amounts).toEqual([6060,4040]);
 });
});
