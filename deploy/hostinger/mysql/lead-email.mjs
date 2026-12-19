import { createHash } from 'node:crypto';
import * as mail from 'nodemailer';
import { withTransaction } from './transaction.mjs';
import { buildOfferPdf, offerPdfFilename } from '../../../src/lib/crm/offer-pdf.mjs';

export function createLeadMailer(env) {
  // Accept common SMTP/Gmail setting names so an existing mail setup on the host works without renaming.
  const pick = (...keys) => keys.map((k) => env[k]?.trim()).find(Boolean);
  const user = pick('HOSTINGER_SMTP_USER', 'SMTP_USER', 'SMTP_USERNAME', 'MAIL_USERNAME', 'GMAIL_USER', 'EMAIL_USER');
  const pass = pick('HOSTINGER_SMTP_PASSWORD', 'SMTP_PASSWORD', 'SMTP_PASS', 'MAIL_PASSWORD', 'GMAIL_APP_PASSWORD', 'GMAIL_PASSWORD', 'EMAIL_PASSWORD')?.replace(/\s+/g, '');
  // Google Workspace also uses company-domain addresses. Other providers set SMTP_HOST.
  const host = pick('HOSTINGER_SMTP_HOST', 'SMTP_HOST', 'MAIL_HOST') ?? 'smtp.gmail.com';
  const from = pick('HOSTINGER_EMAIL_FROM', 'SMTP_FROM', 'MAIL_FROM_ADDRESS', 'EMAIL_FROM') ?? user;
  if (!host || !user || !pass || !from) { console.error('hostinger email: settings-missing'); return null; }
  const port = Number(pick('HOSTINGER_SMTP_PORT', 'SMTP_PORT', 'MAIL_PORT') ?? 465);
  if (![465, 587].includes(port) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from)) throw new Error('hostinger-email-settings-invalid');
  const transport = mail.default.createTransport({ host, port, secure: port === 465, requireTLS: true, auth: { user, pass }, connectionTimeout: 10000, socketTimeout: 20000, tls: { rejectUnauthorized: true } });
  return async (job) => {
    let text = job.body;
    const attachments = [];
    if (job.event_key.startsWith('offer-letter:')) {
      const offer = JSON.parse(job.body);
      if (typeof offer.candidateName !== 'string' || typeof offer.letterBody !== 'string' || !offer.letterBody.trim()) throw new Error('offer-email-invalid');
      text = `Dear ${offer.candidateName},\n\nPlease find your offer letter attached. Kindly review the terms and return a signed copy to confirm your acceptance.\n\nRegards,\nHuman Resources\nInterior Home Expert`;
      attachments.push({ filename: offerPdfFilename(offer.candidateName), content: Buffer.from(await buildOfferPdf(offer.letterBody)), contentType: 'application/pdf' });
    }
    const messageId = `<${createHash('sha256').update(job.event_key).digest('hex')}@${from.split('@')[1]}>`;
    const result = await transport.sendMail({ from: { name: 'Interior Home Expert', address: from }, to: job.recipient, subject: job.subject, text, attachments, messageId, disableFileAccess: true, disableUrlAccess: true });
    if (!result.accepted?.length) throw new Error('email-send-refused');
  };
}
export async function queueLeadEmail(connection, eventKey, email, subject, body) {
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 191) return;
  await connection.execute('INSERT IGNORE INTO hostinger_lead_email_jobs (event_key, recipient, subject, body) VALUES (?, ?, ?, ?)', [eventKey, email, subject, body]);
}
export async function drainLeadEmails(pool, send, limit = 20) {
  if (!send) return { sent: 0, failed: 0, configured: false };
  let sent = 0, failed = 0;
  for (let i = 0; i < Math.min(limit, 20); i++) {
    const result = await withTransaction(pool, async (connection) => {
      const [rows] = await connection.execute("SELECT * FROM hostinger_lead_email_jobs WHERE status = 'pending' AND available_at <= UTC_TIMESTAMP(6) AND attempts < 8 ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED");
      const job = rows[0]; if (!job) return 'empty';
      try {
        await send(job);
        await connection.execute("UPDATE hostinger_lead_email_jobs SET status = 'sent', sent_at = UTC_TIMESTAMP(6), attempts = attempts + 1 WHERE event_key = ?", [job.event_key]);
        return 'sent';
      } catch {
        await connection.execute("UPDATE hostinger_lead_email_jobs SET attempts = attempts + 1, available_at = TIMESTAMPADD(MINUTE, 15, UTC_TIMESTAMP(6)), status = IF(attempts >= 8, 'failed', 'pending') WHERE event_key = ?", [job.event_key]);
        console.error('hostinger lead email: send-failed'); return 'failed';
      }
    });
    if (result === 'empty') break;
    if (result === 'sent') sent++; else failed++;
  }
  return { sent, failed, configured: true };
}
