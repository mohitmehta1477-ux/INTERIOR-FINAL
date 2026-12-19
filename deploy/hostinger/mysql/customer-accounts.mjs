/** Node-only: customer ownership and email proof are independent of employee onboarding. */
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { z } from 'zod';
import { hashPassword, resolveSession, requireRole, revokeUserSessions } from './auth.mjs';
import { withTransaction } from './transaction.mjs';
import { queueLeadEmail } from './lead-email.mjs';

const digest = (t) => createHash('sha256').update(t).digest('hex');
const emailSchema = z.string().trim().email().max(191).transform((s) => s.toLowerCase());

/** Called inside Finance's locked transaction. Existing employee/vendor accounts are never repurposed. */
export async function ensureCustomer(c, projectId, origin) {
  const [projects] = await c.execute('SELECT id,name,customer_user_id,customer_email,customer_name FROM projects WHERE id=? FOR UPDATE', [projectId]);
  const project = projects[0];
  if (!project) throw new Error('project-not-found');
  const parsed = emailSchema.safeParse(project.customer_email);
  if (!parsed.success) return { invited:false, reason:'customer-email-required' };
  const email = parsed.data;
  // Unique identity email serializes competing new registrations; transaction retry never overwrites roles.
  const [people] = await c.execute('SELECT id,is_active FROM profiles WHERE LOWER(TRIM(email))=? ORDER BY id FOR UPDATE', [email]);
  if (people.length > 1) return { invited:false, reason:'customer-account-conflict' };
  let id = people[0]?.id;
  if (id) {
    const [roles] = await c.execute('SELECT role FROM user_roles WHERE user_id=?', [id]);
    if (!people[0].is_active || roles.length !== 1 || roles[0].role !== 'customer' || (project.customer_user_id && project.customer_user_id !== id)) return { invited:false, reason:'customer-account-conflict' };
  } else {
    if (project.customer_user_id) return { invited:false, reason:'customer-account-conflict' };
    id = randomUUID();
    await c.execute('INSERT INTO profiles (id,email,full_name,joined_on,is_active) VALUES (?,?,?,?,1)', [id,email,project.customer_name ?? 'Customer',new Date().toISOString().slice(0,10)]);
    await c.execute("INSERT INTO user_roles (id,user_id,role) VALUES (?,?,'customer')", [randomUUID(),id]);
  }
  const [identities] = await c.execute('SELECT email,password_hash,email_verified_at FROM hostinger_identities WHERE id=? FOR UPDATE', [id]);
  if (identities[0] && identities[0].email !== email) return { invited:false, reason:'customer-account-conflict' };
  if (!identities[0]) await c.execute('INSERT INTO hostinger_identities (id,email) VALUES (?,?)', [id,email]);
  await c.execute('UPDATE projects SET customer_user_id=? WHERE id=?', [id,projectId]);
  if (identities[0]?.password_hash && identities[0]?.email_verified_at) {
    await queueLeadEmail(c,`customer:${id}:project:${projectId}:access`,email,'Your project is ready — Interior Home Expert',`Hello ${project.customer_name ?? 'Customer'},\n\nYour project "${project.name}" has been added to your customer account.\n\nLogin email: ${email}\nSign in: ${origin}\n\nUse your existing password. If you forgot it, choose "Forgot password?" on the sign-in page.\n\nInterior Home Expert`);
    return { invited:false, ready:true };
  }
  const token = randomBytes(32).toString('hex');
  await c.execute('INSERT INTO hostinger_customer_invites (user_id,token_hash,expires_at) VALUES (?,?,TIMESTAMPADD(HOUR,48,UTC_TIMESTAMP(6))) ON DUPLICATE KEY UPDATE token_hash=VALUES(token_hash),expires_at=VALUES(expires_at),used_at=NULL', [id,digest(token)]);
  await queueLeadEmail(c,`customer:${id}:invite:${digest(token)}`,email,'Your project login — Interior Home Expert',`Hello ${project.customer_name ?? 'Customer'},\n\nYour project "${project.name}" is ready.\n\nLogin email: ${email}\nCreate your password securely:\n${origin}/customer-setup/${token}\n\nThis link is valid for 48 hours. After creating your password, sign in at ${origin} with this email and your chosen password to view your projects.\n\nInterior Home Expert`);
  return { invited:true, ready:false };
}

/** Finance resend: accept the payment request id too, so a confirmed payment whose project link was never stored can still reach the customer. */
export async function inviteProjectCustomer(pool, token, input, origin) {
  const data = z.object({ projectId:z.string().uuid().optional(), requestId:z.string().uuid().optional() }).strict().refine((v) => Boolean(v.projectId || v.requestId), { message:'projectId or requestId is required' }).parse(input);
  return withTransaction(pool, async (c) => {
    requireRole(await resolveSession(c,token), ['super_admin','finance_head','finance_manager','finance_executive']);
    let projectId = data.projectId ?? null;
    if (!projectId) {
      const [requests] = await c.execute('SELECT project_id,quotation_id FROM payment_requests WHERE id=?',[data.requestId]);
      if (!requests[0]) throw new Error('payment-not-found');
      projectId = requests[0].project_id ?? null;
      if (!projectId && requests[0].quotation_id) {
        const [quotes] = await c.execute('SELECT project_id FROM quotations WHERE id=?',[requests[0].quotation_id]);
        projectId = quotes[0]?.project_id ?? null;
        if (!projectId) {
          const [projects] = await c.execute('SELECT id FROM projects WHERE quotation_id=? ORDER BY created_at LIMIT 1',[requests[0].quotation_id]);
          projectId = projects[0]?.id ?? null;
        }
      }
    }
    if (!projectId) throw new Error('customer-project-not-ready');
    return ensureCustomer(c,projectId,origin);
  });
}

export async function claimCustomerInvite(pool, input) {
  const d = z.object({ token:z.string().regex(/^[a-f0-9]{64}$/),password:z.string().min(6).max(1024) }).strict().parse(input);
  const hash = digest(d.token);
  const [valid] = await pool.execute('SELECT user_id FROM hostinger_customer_invites WHERE token_hash=? AND used_at IS NULL AND expires_at>UTC_TIMESTAMP(6)', [hash]);
  if (!valid[0]) throw new Error('customer-invite-unavailable');
  const encoded = await hashPassword(d.password);
  return withTransaction(pool, async (c) => {
    // Match provisioning lock order: profile, identity, invitation.
    const [people] = await c.execute('SELECT is_active FROM profiles WHERE id=? FOR UPDATE', [valid[0].user_id]);
    const [identities] = await c.execute('SELECT id,password_hash,email_verified_at FROM hostinger_identities WHERE id=? FOR UPDATE', [valid[0].user_id]);
    const [links] = await c.execute('SELECT user_id FROM hostinger_customer_invites WHERE token_hash=? AND used_at IS NULL AND expires_at>UTC_TIMESTAMP(6) FOR UPDATE', [hash]);
    const [roles] = await c.execute('SELECT role FROM user_roles WHERE user_id=?', [valid[0].user_id]);
    if (!links[0] || !people[0]?.is_active || !identities[0] || (identities[0].password_hash && identities[0].email_verified_at) || roles.length !== 1 || roles[0].role !== 'customer') throw new Error('customer-invite-unavailable');
    await c.execute('UPDATE hostinger_identities SET password_hash=?,email_verified_at=UTC_TIMESTAMP(6),updated_at=UTC_TIMESTAMP(6) WHERE id=?', [encoded,links[0].user_id]);
    await c.execute('UPDATE hostinger_customer_invites SET used_at=UTC_TIMESTAMP(6) WHERE token_hash=?', [hash]);
    await revokeUserSessions(c,links[0].user_id);
    return { ok:true };
  });
}