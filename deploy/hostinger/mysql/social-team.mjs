/** Node-only: the Social Media team and its designations, so HR can onboard its people through normal onboarding.
 * Creates only what is missing; never creates or changes an employee account and never edits an existing designation. */
import { randomUUID } from 'node:crypto';
import { resolveSession } from './auth.mjs';
import { withTransaction } from './transaction.mjs';
import { linkSocialDepartment, socialDepartment } from './social-access.mjs';

const TEAM_NAME = 'Social Media';
/** Order matters: each designation reports to one listed before it. */
const DESIGNATIONS = [
  { title: 'Social Media Head', isHead: true, role: 'team_head', reportsTo: null },
  { title: 'Social Media Manager', isHead: false, role: 'team_member', reportsTo: 'Social Media Head' },
  { title: 'Social Media Executive', isHead: false, role: 'team_member', reportsTo: 'Social Media Manager' },
  { title: 'Video Editor', isHead: false, role: 'team_member', reportsTo: 'Social Media Manager' },
  { title: 'Graphic Designer', isHead: false, role: 'team_member', reportsTo: 'Social Media Manager' },
  { title: 'Video Editor Intern', isHead: false, role: 'team_member', reportsTo: 'Social Media Manager' },
  { title: 'Graphic Design Intern', isHead: false, role: 'team_member', reportsTo: 'Social Media Manager' },
  { title: 'Videographer', isHead: false, role: 'team_member', reportsTo: 'Social Media Manager' },
];
const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

async function setupActor(c, token) {
  const a = await resolveSession(c, token);
  if (!a) throw new Error('not-signed-in');
  if (!a.roles.some((r) => r === 'super_admin' || r === 'hr_head')) throw new Error('permission-denied');
  return a;
}

/** Only for the one-time link: a team created before departments were linked by ID is found once by its name
 * ("Social Media" first, otherwise "Marketing") and its ID is recorded. Access is never decided by this lookup. */
async function unlinkedTeam(c, lock = false) {
  const [rows] = await c.execute(`SELECT id,name,head_id FROM departments WHERE LOWER(name) LIKE '%social media%' OR LOWER(name) LIKE '%marketing%' ORDER BY (LOWER(name) LIKE '%social media%') DESC, created_at, id LIMIT 1${lock ? ' FOR UPDATE' : ''}`);
  return rows[0] ?? null;
}

async function status(c) {
  const linked = await socialDepartment(c);
  const department = linked ?? await unlinkedTeam(c);
  const [existing] = department ? await c.execute('SELECT title FROM designations WHERE department_id = ?', [department.id]) : [[]];
  const [members] = department ? await c.execute('SELECT COUNT(*) n FROM profiles WHERE department_id = ? AND is_active = 1', [department.id]) : [[{ n: 0 }]];
  const designations = DESIGNATIONS.map((d) => ({ title: d.title, exists: existing.some((row) => same(row.title, d.title)) }));
  return {
    team: department ? { name: department.name, headAppointed: Boolean(department.head_id), members: Number(members[0]?.n ?? 0) } : null,
    designations,
    linked: Boolean(linked),
    ready: Boolean(linked) && designations.every((d) => d.exists),
  };
}

export async function socialTeamSetup(pool, token) {
  await setupActor(pool, token);
  return status(pool);
}

export async function createSocialTeam(pool, token) {
  return withTransaction(pool, async (c) => {
    const actor = await setupActor(c, token);
    let department = await socialDepartment(c, true);
    const linkedNow = !department;
    if (!department) {
      department = await unlinkedTeam(c, true);
      if (!department) {
        department = { id: randomUUID(), name: TEAM_NAME, head_id: null };
        await c.execute('INSERT INTO departments (id,name,description) VALUES (?,?,?)', [department.id, TEAM_NAME, 'Social media and marketing content']);
      }
      // From here on the module recognises this department by its ID, whatever it is renamed to.
      await linkSocialDepartment(c, department.id);
      await c.execute('INSERT INTO audit_logs (id, actor_id, entity_type, entity_id, action, field_name, new_value) VALUES (?, ?, ?, ?, ?, ?, ?)', [randomUUID(), actor.id, 'department', department.id, 'update', 'social_team_link', department.id]);
    }
    const [existing] = await c.execute('SELECT id,title FROM designations WHERE department_id = ? FOR UPDATE', [department.id]);
    const ids = new Map(existing.map((row) => [String(row.title).trim().toLowerCase(), row.id]));
    const created = [];
    for (const d of DESIGNATIONS) {
      if (ids.has(d.title.toLowerCase())) continue;
      const id = randomUUID();
      await c.execute('INSERT INTO designations (id,title,department_id,is_head,reports_to_designation_id,default_role) VALUES (?,?,?,?,?,?)', [id, d.title, department.id, d.isHead ? 1 : 0, d.reportsTo ? ids.get(d.reportsTo.toLowerCase()) ?? null : null, d.role]);
      ids.set(d.title.toLowerCase(), id);
      created.push(d.title);
    }
    if (created.length) await c.execute('INSERT INTO audit_logs (id, actor_id, entity_type, entity_id, action, field_name, new_value) VALUES (?, ?, ?, ?, ?, ?, ?)', [randomUUID(), actor.id, 'department', department.id, 'create', 'social_team_setup', created.join(', ')]);
    return { ...await status(c), created, linkedNow };
  });
}
