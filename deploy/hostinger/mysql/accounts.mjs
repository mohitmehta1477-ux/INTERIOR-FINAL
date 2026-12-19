import { randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { socialAccess, socialDepartment } from './social-access.mjs';
import { z } from 'zod';
import { hashPassword, resolveSession, requireRole, revokeUserSessions, verifyPassword } from './auth.mjs';
import { withTransaction } from './transaction.mjs';
import { normalizeEmployeePhone, isValidEmployeePhone } from '../../../src/lib/crm/phone-validation.mjs';
import { syncSalesReporting } from './sales-hierarchy.mjs';

const phone = z.string().transform(normalizeEmployeePhone).refine(isValidEmployeePhone, 'invalid-phone');
const password = z.string().min(6).refine((value) => Buffer.byteLength(value) <= 1024, 'invalid-password-length');
const uuid = z.string().uuid();
const createSchema = z.object({
  email: z.string().trim().email().max(191).transform((value) => value.toLowerCase()),
  password,
  fullName: z.string().trim().min(1).max(300),
  phone,
  personalPhone: phone,
  departmentId: uuid.nullable().default(null),
  designationId: uuid.nullable().default(null),
  employeeCode: z.string().trim().max(100).nullable().default(null),
}).strict();
const accountManagers = ['super_admin', 'hr_head'];

async function manager(connection, token) {
  const actor = await resolveSession(connection, token);
  requireRole(actor, accountManagers);
  return actor;
}

async function assertTarget(connection, actor, userId) {
  const [people] = await connection.execute('SELECT id FROM profiles WHERE id = ? FOR UPDATE', [userId]);
  if (!people[0]) throw new Error('employee-not-found');
  const [roles] = await connection.execute('SELECT role FROM user_roles WHERE user_id = ?', [userId]);
  if (!actor.roles.includes('super_admin') && roles.some((r) => r.role === 'super_admin')) throw new Error('permission-denied');
}

async function position(connection, input) {
  let departmentId = input.departmentId;
  let role = 'sales_executive';
  let designation = null;
  if (input.designationId) {
    const [rows] = await connection.execute('SELECT id, title, department_id, default_role, is_head, reports_to_designation_id FROM designations WHERE id = ? FOR UPDATE', [input.designationId]);
    designation = rows[0];
    if (!designation) throw new Error('designation-not-found');
    if (departmentId && designation.department_id && departmentId !== designation.department_id) throw new Error('designation-team-mismatch');
    departmentId ??= designation.department_id;
    role = designation.default_role ?? role;
  }
  // A position HR adds to the linked Social Media team with no role of its own (the form's default is the sales one)
  // is a member of that team, so the person shows in Assign work like every other member. Matched by department ID only.
  if (designation && !designation.is_head && departmentId && (designation.default_role == null || designation.default_role === 'sales_executive')) {
    const social = await socialDepartment(connection);
    if (social?.id === departmentId) role = 'team_member';
  }
  if (['super_admin', 'customer', 'vendor'].includes(role)) throw new Error('employee-role-refused');
  // The role is read from a designation, never trusted from the browser.
  let headId = null;
  let sales = false;
  if (departmentId) {
    const [departments] = await connection.execute('SELECT id, head_id, name FROM departments WHERE id = ? FOR UPDATE', [departmentId]);
    if (!departments[0]) throw new Error('department-not-found');
    headId = departments[0].head_id;
    sales = String(departments[0].name ?? '').trim().toLowerCase() === 'sales';
  }
  let managerId = null;
  if (!designation?.is_head && !sales) {
    if (designation?.reports_to_designation_id) {
      const [parents] = await connection.execute('SELECT id FROM profiles WHERE designation_id = ? AND is_active = 1 AND (? IS NULL OR department_id = ?) ORDER BY created_at, id LIMIT 1', [designation.reports_to_designation_id, departmentId, departmentId]);
      managerId = parents[0]?.id ?? null;
    }
    if (!managerId && headId) {
      const [heads] = await connection.execute('SELECT id FROM profiles WHERE id = ? AND is_active = 1', [headId]);
      managerId = heads[0]?.id ?? null;
    }
  }
  return { departmentId, role, managerId, title: designation?.title ?? null, sales };
}

/** Moves an employee to a team/designation; reporting head and access role are recalculated on the server. */
export async function assignPosition(pool, token, input) {
  const data = z.object({ userId: uuid, departmentId: uuid.nullable().default(null), designationId: uuid.nullable().default(null) }).strict().parse(input);
  return withTransaction(pool, async (connection) => {
    const actor = await manager(connection, token);
    if (actor.id === data.userId && !actor.roles.includes('super_admin')) throw new Error('permission-denied');
    await assertTarget(connection, actor, data.userId);
    const placement = await position(connection, data);
    const [current] = await connection.execute('SELECT manager_locked, manager_id, department_id FROM profiles WHERE id = ?', [data.userId]);
    const managerId = placement.sales
      ? current[0]?.department_id === placement.departmentId ? current[0]?.manager_id ?? null : null
      : current[0]?.manager_locked ? current[0].manager_id : (placement.managerId === data.userId ? null : placement.managerId);
    await connection.execute('UPDATE profiles SET department_id = ?, designation_id = ?, designation = ?, manager_id = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [placement.departmentId, data.designationId, placement.title, managerId, data.userId]);
    const [roles] = await connection.execute('SELECT role FROM user_roles WHERE user_id = ?', [data.userId]);
    const keepSuper = roles.some((r) => r.role === 'super_admin');
    await connection.execute("DELETE FROM user_roles WHERE user_id = ? AND role NOT IN ('super_admin','customer','vendor')", [data.userId]);
    await connection.execute('INSERT INTO user_roles (id, user_id, role) VALUES (?, ?, ?)', [randomUUID(), data.userId, placement.role]);
    await connection.execute('INSERT INTO audit_logs (id, actor_id, entity_type, entity_id, action, field_name, new_value) VALUES (?, ?, ?, ?, ?, ?, ?)', [randomUUID(), actor.id, 'profile', data.userId, 'update', 'position', `${placement.departmentId ?? ''}/${data.designationId ?? ''}${keepSuper ? '/super_admin' : ''}`]);
    await syncSalesReporting(connection, placement.departmentId);
    if (current[0]?.department_id !== placement.departmentId) await syncSalesReporting(connection, current[0]?.department_id);
    return { ok: true };
  });
}

/** All identity, professional/personal contact and role writes commit together. */
export async function createEmployee(pool, token, input) {
  const data = createSchema.parse(input);
  // Reject unauthorized callers before running the expensive password hash.
  requireRole(await resolveSession(pool, token), accountManagers);
  const encoded = await hashPassword(data.password);
  return withTransaction(pool, async (connection) => {
    await manager(connection, token);
    const placement = await position(connection, data);
    const [existing] = await connection.execute('SELECT id FROM profiles WHERE LOWER(TRIM(email)) = ? LIMIT 1', [data.email]);
    if (existing[0]) throw new Error('account-already-exists');
    const id = randomUUID();
    await connection.execute('INSERT INTO profiles (id, email, full_name, phone, employee_code, joined_on, department_id, designation_id, designation, manager_id, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)', [id, data.email, data.fullName, data.phone, data.employeeCode, new Date().toISOString().slice(0, 10), placement.departmentId, data.designationId, placement.title, placement.managerId]);
    await connection.execute('INSERT INTO hostinger_identities (id, email, password_hash, email_verified_at) VALUES (?, ?, ?, UTC_TIMESTAMP(6))', [id, data.email, encoded]);
    await connection.execute('INSERT INTO employee_personal_contacts (user_id, personal_phone) VALUES (?, ?)', [id, data.personalPhone]);
    await connection.execute('INSERT INTO user_roles (id, user_id, role) VALUES (?, ?, ?)', [randomUUID(), id, placement.role]);
    await syncSalesReporting(connection, placement.departmentId);
    return { userId: id };
  });
}

export async function setEmployeePassword(pool, token, input) {
  const data = z.object({ userId: uuid, password }).strict().parse(input);
  requireRole(await resolveSession(pool, token), accountManagers);
  const encoded = await hashPassword(data.password);
  return withTransaction(pool, async (connection) => {
    const actor = await manager(connection, token);
    await assertTarget(connection, actor, data.userId);
    const [identities] = await connection.execute('SELECT id FROM hostinger_identities WHERE id = ? FOR UPDATE', [data.userId]);
    if (identities[0]) {
      await connection.execute('UPDATE hostinger_identities SET password_hash = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [encoded, data.userId]);
    } else {
      // Imported employee without a Hostinger login yet: an account manager sets it up here.
      const [people] = await connection.execute('SELECT email FROM profiles WHERE id = ?', [data.userId]);
      const email = String(people[0]?.email ?? '').trim().toLowerCase();
      if (!email) throw new Error('employee-email-missing');
      await connection.execute('INSERT INTO hostinger_identities (id, email, password_hash, email_verified_at) VALUES (?, ?, ?, UTC_TIMESTAMP(6))', [data.userId, email, encoded]);
    }
    await revokeUserSessions(connection, data.userId);
    return { ok: true };
  });
}

/** Removes CRM access while keeping the profile so past leads and history keep their owner. */
export async function removeEmployee(pool, token, input) {
  const data = z.object({ userId: uuid }).strict().parse(input);
  return withTransaction(pool, async (connection) => {
    const actor = await manager(connection, token);
    if (actor.id === data.userId) throw new Error('self-delete-refused');
    await assertTarget(connection, actor, data.userId);
    const [people] = await connection.execute('SELECT department_id FROM profiles WHERE id = ?', [data.userId]);
    await connection.execute('UPDATE profiles SET is_active = 0 WHERE id = ?', [data.userId]);
    await revokeUserSessions(connection, data.userId);
    await connection.execute('UPDATE hostinger_identities SET password_hash = NULL, updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [data.userId]);
    await connection.execute('DELETE FROM employee_personal_contacts WHERE user_id = ?', [data.userId]);
    await syncSalesReporting(connection, people[0]?.department_id);
    return { ok: true };
  });
}

export async function changeOwnPassword(pool, token, input) {
  const data = z.object({ currentPassword: z.string().min(1).max(1024), password }).strict().parse(input);
  if (!await resolveSession(pool, token)) throw new Error('not-signed-in');
  const encoded = await hashPassword(data.password);
  return withTransaction(pool, async (connection) => {
    const actor = await resolveSession(connection, token);
    if (!actor) throw new Error('not-signed-in');
    const [rows] = await connection.execute('SELECT password_hash FROM hostinger_identities WHERE id = ? FOR UPDATE', [actor.id]);
    if (!await verifyPassword(data.currentPassword, rows[0]?.password_hash)) throw new Error('current-password-refused');
    await connection.execute('UPDATE hostinger_identities SET password_hash = ?, updated_at = UTC_TIMESTAMP(6) WHERE id = ?', [encoded, actor.id]);
    await revokeUserSessions(connection, actor.id);
    return { ok: true, signInAgain: true };
  });
}

export async function listEmployees(pool, token) {
  await manager(pool, token);
  const [rows] = await pool.execute('SELECT p.id, p.email, p.full_name, p.phone, c.personal_phone, p.department_id, p.designation_id, p.manager_id, p.employee_code, p.is_active FROM profiles p LEFT JOIN employee_personal_contacts c ON c.user_id = p.id ORDER BY p.created_at DESC LIMIT 500');
  return rows.map((r) => ({ id: r.id, email: r.email, fullName: r.full_name, phone: r.phone, personalPhone: r.personal_phone, departmentId: r.department_id, designationId: r.designation_id, managerId: r.manager_id, employeeCode: r.employee_code, isActive: Boolean(r.is_active) }));
}
const staffRoles = ['super_admin', 'sales_head', 'sales_executive', 'team_head', 'team_member', 'finance_head', 'finance_manager', 'finance_executive', 'hr_head', 'hr_executive'];
const PROFILE_SQL = 'p.id, p.full_name, p.email, p.company, p.employee_code, p.designation, p.designation_id, p.phone, p.department_id, p.manager_id, p.manager_locked, p.is_active, p.joined_on';
const toProfile = (r) => ({ id: r.id, full_name: r.full_name, email: r.email, company: r.company ?? null, employee_code: r.employee_code, designation: r.designation ?? null, designation_id: r.designation_id, phone: r.phone, department_id: r.department_id, manager_id: r.manager_id, manager_locked: Boolean(r.manager_locked), is_active: Boolean(r.is_active), joined_on: r.joined_on });

/** Signed-in user's own profile and server-verified roles. */
export async function currentUser(pool, token) {
  const actor = await resolveSession(pool, token);
  if (!actor) throw new Error('not-signed-in');
  const [rows] = await pool.execute(`SELECT ${PROFILE_SQL} FROM profiles p WHERE p.id = ?`, [actor.id]);
  const row = rows[0];
  // The Social Media menu and its level come from the same HRMS check every social action repeats on the server.
  const access = await socialAccess(pool, actor);
  const socialMedia = access.superAdmin || access.member;
  const socialManager = socialMedia && access.manager;
  const socialHead = socialMedia && access.head;
  return { id: actor.id, profile: row ? toProfile(row) : null, roles: actor.roles, socialMedia, socialManager, socialHead };
}

/** Staff directory: professional details and roles only — personal numbers never included. */
export async function listTeam(pool, token) {
  const actor = await resolveSession(pool, token);
  if (!actor) throw new Error('not-signed-in');
  if (!actor.roles.some((role) => staffRoles.includes(role))) return [];
  const [rows] = await pool.execute(`SELECT ${PROFILE_SQL} FROM profiles p WHERE p.is_active = 1 ORDER BY p.full_name LIMIT 2000`);
  const [roleRows] = await pool.execute('SELECT user_id, role FROM user_roles');
  const map = new Map();
  for (const r of roleRows) map.set(r.user_id, [...(map.get(r.user_id) ?? []), r.role]);
  return rows.map((r) => ({ ...toProfile(r), roles: map.get(r.id) ?? [] }));
}

export async function listDepartments(pool, token) {
  const actor = await resolveSession(pool, token);
  if (!actor?.roles.some((role) => staffRoles.includes(role))) throw new Error('permission-denied');
  const [rows] = await pool.execute('SELECT id, name, description, head_id FROM departments ORDER BY name');
  return rows;
}

export async function listDesignations(pool, token) {
  const actor = await resolveSession(pool, token);
  if (!actor?.roles.some((role) => staffRoles.includes(role))) throw new Error('permission-denied');
  const [rows] = await pool.execute('SELECT id, title, level, department_id, description, is_head, reports_to_designation_id, default_role FROM designations ORDER BY title');
  return rows.map((r) => ({ ...r, level: r.level === null ? null : Number(r.level), is_head: Boolean(r.is_head) }));
}

const setupDigest = (value) => createHash('sha256').update(String(value)).digest();

/**
 * One-time Hostinger login setup for an EXISTING Super Admin profile.
 * Needs the private HOSTINGER_SETUP_TOKEN; refuses once that admin already has a login.
 */
export async function setupSuperAdmin(pool, configuredToken, input) {
  if (typeof configuredToken !== 'string' || configuredToken.length < 24) throw new Error('setup-disabled');
  const data = z.object({ setupToken: z.string().min(1).max(512), email: z.string().trim().email().max(191).transform((v) => v.toLowerCase()), password }).strict().parse(input);
  if (!timingSafeEqual(setupDigest(data.setupToken), setupDigest(configuredToken))) throw new Error('setup-refused');
  const encoded = await hashPassword(data.password);
  return withTransaction(pool, async (connection) => {
    const [people] = await connection.execute('SELECT id, email FROM profiles WHERE LOWER(TRIM(email)) = ? LIMIT 1 FOR UPDATE', [data.email]);
    const person = people[0];
    if (!person) throw new Error('setup-refused');
    const [roleRows] = await connection.execute('SELECT role FROM user_roles WHERE user_id = ?', [person.id]);
    if (!roleRows.some((r) => r.role === 'super_admin')) throw new Error('setup-refused');
    const [identities] = await connection.execute('SELECT id FROM hostinger_identities WHERE id = ? FOR UPDATE', [person.id]);
    if (identities[0]) throw new Error('setup-already-done');
    await connection.execute('INSERT INTO hostinger_identities (id, email, password_hash, email_verified_at) VALUES (?, ?, ?, UTC_TIMESTAMP(6))', [person.id, data.email, encoded]);
    return { ok: true };
  });
}
