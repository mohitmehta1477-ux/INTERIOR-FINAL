/** Node-only: reminders nobody triggers by hand, on the one-minute timer. Each goes into the CRM's own notifications.
 * A task due within a day reminds its employee; an overdue task tells the employee and the person they report to in HRMS;
 * a platform sign-in that is about to run out, or needs Reconnect, tells the Super Admin who connected it.
 * `hostinger_social_reminders` holds one row per reminder and person, so nothing is sent twice; a changed deadline or a
 * new sign-in is a new reminder. */
import { withTransaction } from './transaction.mjs';
import { socialNotify, socialSqlDate } from './social.mjs';

const OPEN = "('assigned','in_progress','revision_required')";
const names = { facebook: 'Facebook', instagram: 'Instagram', youtube: 'YouTube' };

/** True the first time this reminder is recorded for this person. */
async function first(c, ref, kind, mark, userId) {
  const [done] = await c.execute('INSERT IGNORE INTO hostinger_social_reminders (ref,kind,mark,user_id) VALUES (?,?,?,?)', [ref, kind, String(mark).slice(0, 40), userId]);
  return done.affectedRows === 1;
}

export async function runSocialReminders(pool, now = new Date()) {
  const at = socialSqlDate(now.toISOString());
  try {
    return await withTransaction(pool, async (c) => {
      let sent = 0;
      // Due within the next 24 hours and not handed in yet: the employee only.
      const [soon] = await c.execute(`SELECT t.id,t.title,t.deadline,t.assignee_id FROM hostinger_social_tasks t JOIN profiles p ON p.id=t.assignee_id AND p.is_active=1
        WHERE t.status IN ${OPEN} AND t.deadline >= ? AND t.deadline < TIMESTAMPADD(HOUR,24,?) ORDER BY t.deadline LIMIT 200`, [at, at]);
      for (const t of soon) if (await first(c, t.id, 'due_soon', t.deadline, t.assignee_id)) { await socialNotify(c, t.assignee_id, 'Social work due within 24 hours', t.title); sent += 1; }
      // Past its deadline in the last week: the employee and their reporting manager (the task's manager when HRMS names none).
      const [late] = await c.execute(`SELECT t.id,t.title,t.deadline,t.assignee_id,COALESCE(m.id,t.manager_id) manager_id,p.full_name assignee FROM hostinger_social_tasks t
        JOIN profiles p ON p.id=t.assignee_id AND p.is_active=1 LEFT JOIN profiles m ON m.id=p.manager_id AND m.is_active=1
        WHERE t.status IN ${OPEN} AND t.deadline < ? AND t.deadline >= TIMESTAMPADD(DAY,-7,?) ORDER BY t.deadline LIMIT 200`, [at, at]);
      for (const t of late) {
        if (await first(c, t.id, 'overdue', t.deadline, t.assignee_id)) { await socialNotify(c, t.assignee_id, 'Social work is overdue', t.title); sent += 1; }
        if (t.manager_id && t.manager_id !== t.assignee_id && await first(c, t.id, 'overdue', t.deadline, t.manager_id)) { await socialNotify(c, t.manager_id, 'Social work is overdue', `${t.assignee}: ${t.title}`); sent += 1; }
      }
      // Platform sign-ins: Reconnect needed, or running out within a week because renewal did not go through.
      const [links] = await c.execute(`SELECT k.platform,k.connected_by,k.connected_at,k.token_expires_at,k.needs_reconnect FROM hostinger_social_connections k JOIN profiles p ON p.id=k.connected_by AND p.is_active=1
        WHERE k.needs_reconnect = 1 OR (k.token_expires_at IS NOT NULL AND k.token_expires_at < TIMESTAMPADD(DAY,7,?))`, [at]);
      for (const k of links) {
        const name = names[k.platform] ?? k.platform;
        if (k.needs_reconnect) { if (await first(c, k.platform, 'reconnect', k.connected_at, k.connected_by)) { await socialNotify(c, k.connected_by, `${name} needs Reconnect`, 'Automatic posting to this account is paused until it is reconnected in Social Media settings.'); sent += 1; } }
        else if (await first(c, k.platform, 'expiring', k.token_expires_at, k.connected_by)) { await socialNotify(c, k.connected_by, `${name} sign-in is about to run out`, 'Open Social Media settings and press Reconnect to keep automatic posting working.'); sent += 1; }
      }
      return { ready: true, sent };
    });
  } catch (error) {
    // Before the reminder table (or the connection table) is imported, reminders simply wait.
    if (error?.code === 'ER_NO_SUCH_TABLE') return { ready: false, sent: 0 };
    throw error;
  }
}
