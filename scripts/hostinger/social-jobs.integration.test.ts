import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { runSocialReminders } from '../../deploy/hostinger/mysql/social-reminders.mjs';
import { runSocialRecurring } from '../../deploy/hostinger/mysql/social-workflow.mjs';
import { startBackgroundJobs } from './start-jobs.mjs';

const socketPath = process.env['HOSTINGER_TEST_SOCKET'];
const sql = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');
const runtime = new URL('file:///srv/app/.output/server/hostinger/account-runtime.cjs');

describe('background jobs at launch', () => {
  it('starts the jobs with the server on Hostinger, and never stops the server when they cannot start', async () => {
    const start = vi.fn();
    expect(await startBackgroundJobs(runtime, { CRM_BACKEND: 'hostinger' }, async () => ({ getAccountHandler: start }))).toBe('started');
    expect(start).toHaveBeenCalledTimes(1);
    expect(await startBackgroundJobs(runtime, { CRM_BACKEND: 'hostinger' }, async () => { throw new Error('file missing'); })).toBe('waiting');
    expect(await startBackgroundJobs(runtime, {}, async () => ({ getAccountHandler: start }))).toBe('off');
    expect(start).toHaveBeenCalledTimes(1);
  });
});

describe.skipIf(!socketPath)('Hostinger social background jobs on isolated MySQL', () => {
  const database = { socketPath, user: 'root', database: 'social_jobs_test', multipleStatements: true, timezone: 'Z', dateStrings: true };
  let pool: mysql.Pool, other: mysql.Pool;
  const head = randomUUID(), editor = randomUUID(), dept = randomUUID();
  const origin = 'https://crm.example.invalid', token = 'j'.repeat(40);
  const count = async (query: string) => { const [rows] = await pool.query<mysql.RowDataPacket[]>(query); return Number(rows[0]?.['n']); };
  const cron = (handler: (r: Request) => Promise<Response>, authorization: string) => handler(new Request(`${origin}/api/public/hostinger-lead-jobs`, { method: 'POST', headers: { authorization } }));

  beforeAll(async () => {
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('DROP DATABASE IF EXISTS social_jobs_test; CREATE DATABASE social_jobs_test'); await pool.end();
    pool = mysql.createPool(database);
    // A second pool stands for a second server process, or the process that takes over after a restart.
    other = mysql.createPool(database);
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/all-additive-tables.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    await pool.execute("INSERT INTO departments (id,name,head_id) VALUES (?,'Social Media',?)", [dept, head]);
    for (const [id, mgr, name] of [[head, null, 'Hema Head'], [editor, head, 'Esha Editor']]) await pool.execute('INSERT INTO profiles (id,email,full_name,phone,is_active,joined_on,department_id,manager_id) VALUES (?,?,?,?,1,?,?,?)', [id, `${id}@example.invalid`, name, '+919800000001', '2026-01-01', dept, mgr]);
    await pool.execute("INSERT INTO user_roles (id,user_id,role) VALUES (?,?,'team_member')", [randomUUID(), editor]);
    const now = Date.now();
    await pool.execute("INSERT INTO hostinger_social_recurring (id,department_id,manager_id,assignee_id,title,category,priority,instructions,target,frequency,duration_hours,next_run) VALUES (?,?,?,?,'Daily story','social_media','medium','Post the site story',1,'daily',48,?)", [randomUUID(), dept, head, editor, sql(new Date(now - 3600000))]);
    await pool.execute("INSERT INTO hostinger_social_tasks (id,department_id,manager_id,assignee_id,title,category,priority,instructions,start_at,deadline,target,status) VALUES (?,?,?,?,'Late reel','social_media','medium','Brief',?,?,1,'assigned')", [randomUUID(), dept, head, editor, sql(new Date(now - 86400000 * 3)), sql(new Date(now - 3600000 * 5))]);
  });
  afterAll(async () => { await other?.end(); if (pool) { await pool.query('DROP DATABASE social_jobs_test'); await pool.end(); } });

  it('runs the jobs from the scheduler call with the private token and no login, and refuses any other caller', async () => {
    const runJobs = vi.fn(async () => { await runSocialRecurring(pool); await runSocialReminders(pool); });
    const handler = createAccountHandler({ pool, origin, consumeRateLimit: async () => true, cronToken: token, runJobs });
    expect((await cron(handler, 'Bearer wrong')).status).toBe(403);
    expect(runJobs).not.toHaveBeenCalled();
    const reply = await cron(handler, `Bearer ${token}`);
    expect(reply.status).toBe(200);
    expect(await reply.json()).toMatchObject({ jobs: 'done' });
    expect(runJobs).toHaveBeenCalledTimes(1);
    expect(await count("SELECT COUNT(*) n FROM hostinger_social_tasks WHERE title='Daily story'")).toBe(1);
    expect(await count("SELECT COUNT(*) n FROM notifications WHERE title='Social work is overdue'")).toBe(2);
  });

  it('creates nothing twice when two server processes, or a restarted one, run the same jobs at the same moment', async () => {
    await pool.execute('UPDATE hostinger_social_recurring SET next_run = next_run - INTERVAL 1 DAY');
    await pool.query('DELETE FROM hostinger_social_reminders; DELETE FROM notifications');
    await Promise.allSettled([runSocialRecurring(pool), runSocialRecurring(other), runSocialReminders(pool), runSocialReminders(other)]);
    // A pass that lost the race is simply repeated by the next minute's run.
    await runSocialRecurring(other); await runSocialReminders(other);
    expect(await count("SELECT COUNT(*) n FROM hostinger_social_tasks WHERE title='Daily story'")).toBe(2);
    expect(await count("SELECT COUNT(*) n FROM notifications WHERE title='Social work is overdue' AND body LIKE '%Late reel'")).toBe(2);
    expect(await count("SELECT COUNT(*) n FROM notifications WHERE title='New social work assigned'")).toBe(1);
  });
});
