import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { runSocialReminders } from '../../deploy/hostinger/mysql/social-reminders.mjs';

const socketPath = process.env['HOSTINGER_TEST_SOCKET'];
const sql = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');

describe.skipIf(!socketPath)('Hostinger social reminders on isolated MySQL', () => {
  let pool: mysql.Pool;
  const admin = randomUUID(), head = randomUUID(), manager = randomUUID(), editor = randomUUID(), designer = randomUUID(), dept = randomUUID();
  const now = new Date('2027-03-15T06:00:00Z');
  const hours = (n: number) => new Date(now.getTime() + n * 3600000);
  const notes = async () => {
    const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT user_id,title,body FROM notifications ORDER BY title,body,user_id');
    return rows.map((r) => [String(r['user_id']), String(r['title']), String(r['body'])]);
  };
  async function task(title: string, assignee: string, status: string, deadline: Date) {
    const id = randomUUID();
    await pool.execute('INSERT INTO hostinger_social_tasks (id,department_id,manager_id,assignee_id,title,category,priority,instructions,start_at,deadline,target,status) VALUES (?,?,?,?,?,?,?,?,?,?,1,?)', [id, dept, head, assignee, title, 'social_media', 'medium', 'Brief', sql(hours(-200)), sql(deadline), status]);
    return id;
  }

  beforeAll(async () => {
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('DROP DATABASE IF EXISTS social_reminders_test; CREATE DATABASE social_reminders_test'); await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'social_reminders_test', multipleStatements: true, timezone: 'Z', dateStrings: true });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/all-additive-tables.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    await pool.execute("INSERT INTO departments (id,name,head_id) VALUES (?,'Social Media',?)", [dept, head]);
    const people: [string, string | null, string][] = [[admin, null, 'Asha Admin'], [head, null, 'Hema Head'], [manager, head, 'Mohan Manager'], [editor, manager, 'Esha Editor'], [designer, manager, 'Dev Designer']];
    for (const [id, mgr, name] of people) await pool.execute('INSERT INTO profiles (id,email,full_name,phone,is_active,joined_on,department_id,manager_id) VALUES (?,?,?,?,1,?,?,?)', [id, `${id}@example.invalid`, name, '+919800000001', '2026-01-01', dept, mgr]);
  });
  afterAll(async () => { if (pool) { await pool.query('DROP DATABASE social_reminders_test'); await pool.end(); } });

  it('reminds the employee of a deadline within a day and tells the employee and their reporting manager about overdue work, each once', async () => {
    await task('Due tomorrow', editor, 'in_progress', hours(20));
    await task('Due next week', editor, 'assigned', hours(100));
    const late = await task('Late reel', designer, 'assigned', hours(-5));
    await task('Late but handed in', designer, 'submitted', hours(-5));
    await task('Late and approved', designer, 'approved', hours(-5));
    await task('Old overdue', designer, 'assigned', hours(-24 * 30));
    expect(await runSocialReminders(pool, now)).toEqual({ ready: true, sent: 3 });
    expect(await notes()).toEqual([
      [editor, 'Social work due within 24 hours', 'Due tomorrow'],
      [manager, 'Social work is overdue', 'Dev Designer: Late reel'],
      [designer, 'Social work is overdue', 'Late reel'],
    ].toSorted((a, b) => `${a[1]}${a[2]}${a[0]}`.localeCompare(`${b[1]}${b[2]}${b[0]}`)));
    // The timer runs every minute: nothing is repeated.
    expect(await runSocialReminders(pool, new Date(now.getTime() + 60000))).toEqual({ ready: true, sent: 0 });
    expect(await runSocialReminders(pool, hours(2))).toEqual({ ready: true, sent: 0 });
    // An extended deadline that comes close again is a new reminder; the old overdue notice is not repeated.
    await pool.execute('UPDATE hostinger_social_tasks SET deadline = ? WHERE id = ?', [sql(hours(10)), late]);
    expect(await runSocialReminders(pool, hours(2))).toEqual({ ready: true, sent: 1 });
    expect((await notes()).filter((n) => n[2] === 'Late reel').map((n) => n[1]).toSorted()).toEqual(['Social work due within 24 hours', 'Social work is overdue']);
  });

  it('tells only the Super Admin who connected an account when its sign-in is running out or needs Reconnect, once', async () => {
    await pool.query('DELETE FROM notifications');
    await pool.execute("INSERT INTO hostinger_social_connections (platform,account_name,method,token_expires_at,connected_by,needs_reconnect) VALUES ('facebook','Showroom','oauth',?,?,0),('instagram','Showroom','oauth',?,?,1),('youtube','Channel','oauth',?,?,0)", [sql(hours(48)), admin, sql(hours(900)), admin, sql(hours(900)), admin]);
    const later = hours(3);
    expect(await runSocialReminders(pool, later)).toEqual({ ready: true, sent: 2 });
    expect((await notes()).map((n) => [n[0], n[1]])).toEqual([[admin, 'Facebook sign-in is about to run out'], [admin, 'Instagram needs Reconnect']]);
    expect(await runSocialReminders(pool, hours(4))).toEqual({ ready: true, sent: 0 });
  });

  it('waits quietly while the reminder table has not been imported', async () => {
    await pool.query('DROP TABLE hostinger_social_reminders');
    expect(await runSocialReminders(pool, hours(5))).toEqual({ ready: false, sent: 0 });
  });
});
