/** Node-only: the two lookups the task workflow and the ads module share. Kept apart so neither imports the other. */
import { AD_WORK_TYPE, adSource } from './ads-rules.mjs';

const missingTable = (error) => error?.code === 'ER_NO_SUCH_TABLE';

/** Whether a task was assigned as an ad campaign. False on a database that has no work types yet. */
export async function isAdTask(c, taskId) {
  try {
    const [rows] = await c.execute('SELECT work_type FROM hostinger_social_task_types WHERE task_id = ?', [taskId]);
    return rows[0]?.work_type === AD_WORK_TYPE;
  } catch (error) { if (missingTable(error)) return false; throw error; }
}

/** The campaign prepared on a task, or null. Null as well before the ads tables are imported. */
export async function adCampaignOf(c, taskId, lock = false) {
  try {
    const [rows] = await c.execute(`SELECT * FROM hostinger_ads_campaigns WHERE task_id = ?${lock ? ' FOR UPDATE' : ''}`, [taskId]);
    return rows[0] ?? null;
  } catch (error) { if (missingTable(error)) return null; throw error; }
}

export const adsTableMissing = missingTable;

/** The public enquiry form opened from an ad carries the campaign's short code: which campaign it is, or null. */
export async function adCampaignByCode(c, code) {
  if (typeof code !== 'string' || !/^[a-f0-9]{12}$/.test(code)) return null;
  try {
    const [rows] = await c.execute('SELECT id,provider,name FROM hostinger_ads_campaigns WHERE code = ?', [code]);
    return rows[0] ? { id: rows[0].id, provider: rows[0].provider, source: adSource(rows[0].provider, rows[0].name) } : null;
  } catch (error) { if (missingTable(error)) return null; throw error; }
}
