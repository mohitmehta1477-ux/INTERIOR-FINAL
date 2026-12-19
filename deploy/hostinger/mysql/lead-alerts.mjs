import { randomUUID, timingSafeEqual } from 'node:crypto';
import { withTransaction } from './transaction.mjs';
import { staleLevel } from '../../../src/lib/crm/staleness.ts';
const iso = (v) => v instanceof Date ? v.toISOString() : v;

export function verifyLeadJobToken(request, secret) {
 if (!secret || secret.length < 32) return false;
 const value = request.headers.get('authorization') ?? '';
 const expected = `Bearer ${secret}`;
 const actualBytes = Buffer.from(value), expectedBytes = Buffer.from(expected);
 return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}
export async function scanStaleLeads(pool, now = new Date()) {
 return withTransaction(pool, async (connection) => {
   await connection.execute('SELECT id FROM profiles ORDER BY id FOR UPDATE');
   const [rows] = await connection.execute("SELECT l.id,l.name,l.created_at,l.status,l.next_follow_up,l.assigned_to,p.full_name,p.email,p.manager_id,d.head_id, (SELECT MAX(a.completed_at) FROM lead_activities a WHERE a.lead_id = l.id) last_activity FROM leads l JOIN profiles p ON p.id = l.assigned_to LEFT JOIN departments d ON d.id = p.department_id WHERE l.status NOT IN ('lost','qualified','cancelled') AND l.next_follow_up IS NULL ORDER BY l.id LIMIT 500");
   let warned = 0, escalated = 0;
   for (const lead of rows) {
     const { level, days } = staleLevel({ lead: { ...lead, created_at: iso(lead.created_at) }, lastActivityAt: iso(lead.last_activity), closed: false, now });
     if (level === 'ok') continue;
     const notify = async (userId, email, title, body, suffix) => {
       const key = `stale-${lead.id}-${level}-${suffix}-${now.toISOString().slice(0,10)}`;
       const [existing] = await connection.execute('SELECT event_key FROM hostinger_lead_email_jobs WHERE event_key = ?', [key]);
       if (existing.length) return false;
       // A job row doubles as durable notification deduplication even without email.
       await connection.execute("INSERT INTO hostinger_lead_email_jobs (event_key,recipient,subject,body,status) VALUES (?, ?, ?, ?, ?)", [key, email || '', title, body, email ? 'pending' : 'skipped']);
       await connection.execute("INSERT INTO notifications (id,user_id,title,body,link,is_read) VALUES (?, ?, ?, ?, '/leads', 0)", [randomUUID(), userId, title, body]);
       return true;
     };
     if (await notify(lead.assigned_to, lead.email, `${level === 'late' ? 'Urgent' : 'Reminder'}: ${lead.name} idle ${days} days`, 'Please log an activity or set a follow-up date.', 'owner')) { if (level === 'late') escalated++; else warned++; }
     const headId = lead.manager_id ?? lead.head_id;
     if (level === 'late' && headId && headId !== lead.assigned_to) {
       const [heads] = await connection.execute('SELECT id,email FROM profiles WHERE id = ? AND is_active = 1', [headId]);
       if (heads[0]) await notify(headId, heads[0].email, `${lead.full_name}: ${lead.name} idle ${days} days`, 'Please review this enquiry with the assigned executive.', 'head');
     }
   }
   return { scanned: rows.length, warned, escalated };
 });
}
