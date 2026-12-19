/** Node-only: where connected ad accounts are kept. The first account of a platform stays in the original table
 * (one row per platform), every further one goes to hostinger_ads_more_accounts, so existing rows are never moved or
 * changed. Everything else reads and writes accounts only through these helpers. */
import { adsTableMissing } from './ads-task.mjs';

const TABLES = ['hostinger_ads_accounts', 'hostinger_ads_more_accounts'];
const COLUMNS = 'provider,account_id,account_name,currency,encrypted_credentials,token_expires_at,connected_by,connected_at,last_sync_at,last_error,needs_reconnect,renewed_at';

/** Connected ad accounts, the first-connected of each platform first; optionally of one platform or one account.
 * A database without the second table simply has one account per platform. */
export async function accountRows(c, provider = null, accountId = null) {
  const where = [provider ? 'provider = ?' : '', accountId ? 'account_id = ?' : ''].filter(Boolean), values = [provider, accountId].filter(Boolean);
  const rows = [];
  for (const table of TABLES) {
    try {
      const [found] = await c.execute(`SELECT ${COLUMNS} FROM ${table}${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY connected_at`, values);
      rows.push(...found.map((row) => ({ ...row, table })));
    } catch (error) { if (table === TABLES[0] || !adsTableMissing(error)) throw error; }
  }
  return rows;
}

/** Changes the matching accounts in whichever table holds them. `set` is SQL with its own values first. */
export async function updateAccounts(c, set, values, provider, accountId = null) {
  for (const table of TABLES) {
    try { await c.execute(`UPDATE ${table} SET ${set} WHERE provider = ?${accountId ? ' AND account_id = ?' : ''}`, [...values, provider, ...(accountId ? [accountId] : [])]); } catch (error) { if (table === TABLES[0] || !adsTableMissing(error)) throw error; }
  }
}

/** Removes one account, or every account of the platform when none is named. */
export async function removeAccounts(c, provider, accountId = null) {
  for (const table of TABLES) {
    try { await c.execute(`DELETE FROM ${table} WHERE provider = ?${accountId ? ' AND account_id = ?' : ''}`, [provider, ...(accountId ? [accountId] : [])]); } catch (error) { if (table === TABLES[0] || !adsTableMissing(error)) throw error; }
  }
}

/** Saves a newly authorised account. Signing in again for an account already connected replaces its stored access in place. */
export async function storeAccount(c, v) {
  const all = await accountRows(c, v.provider);
  const table = all.find((row) => row.account_id === v.accountId)?.table ?? (all.some((row) => row.table === TABLES[0]) ? TABLES[1] : TABLES[0]);
  try {
    await c.execute(`DELETE FROM ${table} WHERE provider = ? AND account_id = ?`, [v.provider, v.accountId]);
    await c.execute(`INSERT INTO ${table} (provider,account_id,account_name,currency,encrypted_credentials,token_expires_at,connected_by) VALUES (?,?,?,?,?,?,?)`, [v.provider, v.accountId, v.accountName, v.currency, v.credentials, v.expiresAt, v.connectedBy]);
  } catch (error) { if (adsTableMissing(error)) throw new Error('hr-tables-missing', { cause: error }); throw error; }
}
