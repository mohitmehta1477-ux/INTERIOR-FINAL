/** Node-only: campaigns created directly at Meta or Google, outside the CRM. Each connected ad account is read about
 * every half hour: its campaigns are listed, their daily figures stored and their form leads brought into Lead Desk.
 * Nothing is ever sent to a platform from here. Duplicates cannot arise: a campaign is one row per platform, account and
 * platform id; a day's figures are one row per campaign and day; a lead is one row per platform lead id. A campaign the
 * CRM launched itself is never listed a second time as an outside one. */
import { randomUUID } from 'node:crypto';
import { withTransaction } from './transaction.mjs';
import { socialIso, socialSqlDate } from './social.mjs';
import { enquiryOwner } from './public-enquiry.mjs';
import { adSource, leadFromFields } from './ads-rules.mjs';
import { adsTableMissing } from './ads-task.mjs';
import { accountRows } from './ads-accounts.mjs';
import { adsAccount, noteAdsSync } from './ads-connect.mjs';
import { AdsError, googleAccountCampaigns, googleAccountMetrics, googleLeadSubmissions, metaAccountCampaigns, metaAccountInsights, metaFormLeads, metaLeadForms } from './ads-platforms.mjs';

const EVERY_MINUTES = 30, MAX_PAGES = 10, MAX_FORMS = 25;
const parse = (text) => { try { const d = JSON.parse(text); return d && typeof d === 'object' ? d : null; } catch { return null; } };
/** A Page or form the sign-in may not read is passed over; any other failure stops the read. */
const skip = (error) => { if (!(error instanceof AdsError) || !['refused', 'permission'].includes(error.category)) throw error; return []; };

/** One ad lead into Lead Desk, marked with its campaign. A lead already brought in is skipped; a repeat enquirer goes to
 * the executive who already has them, like every enquiry. Returns true when a lead was created. */
export async function addAdLead(pool, campaign, lead) {
  const person = leadFromFields(lead.fields);
  return withTransaction(pool, async (c) => {
    const [current] = await c.execute('SELECT id FROM hostinger_ads_campaigns WHERE id=? FOR UPDATE', [campaign.id]);
    if (!current.length) {
      const [external] = await c.execute('SELECT id FROM hostinger_ads_external_campaigns WHERE id=? FOR UPDATE', [campaign.id]);
      if (!external.length) return false;
    }
    const [seen] = await c.execute('SELECT lead_id FROM hostinger_ads_leads WHERE provider = ? AND external_id = ?', [campaign.provider, lead.id]);
    if (seen.length) return false;
    const owner = await enquiryOwner(c, person.phone, person.email);
    if (!owner) return false;
    const id = randomUUID(), leadCode = `IHE-${id.slice(0, 8).toUpperCase()}`;
    const values = { id, lead_code: leadCode, user_id: owner, assigned_to: owner, created_by: null, name: person.name, phone: person.phone || null, email: person.email || null, city: person.city || null, project_type: 'other', status: 'follow_up', source: adSource(campaign.provider, campaign.name), notes: person.notes || null };
    const keys = Object.keys(values);
    await c.execute(`INSERT INTO leads (${keys.map((k) => `\`${k}\``).join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map((k) => values[k]));
    await c.execute('INSERT INTO hostinger_ads_leads (lead_id,campaign_id,provider,external_id) VALUES (?,?,?,?)', [id, campaign.id, campaign.provider, lead.id]);
    await c.execute("INSERT INTO audit_logs (id, actor_id, entity_type, entity_id, entity_label, action) VALUES (?, NULL, 'lead', ?, ?, 'ad_lead')", [randomUUID(), id, person.name]);
    await c.execute("INSERT INTO notifications (id,user_id,title,body,link,is_read) VALUES (?, ?, ?, ?, '/leads', 0)", [randomUUID(), owner, 'New ad lead received', `${person.name} · ${campaign.name}`]);
    return true;
  });
}

/** The platform's id of each campaign the CRM launched from this account, with the CRM campaign it belongs to. */
async function ownCampaigns(c, provider, accountId) {
  const [rows] = await c.execute('SELECT id,provider,name,external FROM hostinger_ads_campaigns WHERE provider = ? AND external IS NOT NULL', [provider]);
  const own = new Map();
  for (const row of rows) {
    const external = parse(row.external);
    if (!external || external.accountId !== accountId) continue;
    const key = provider === 'meta' ? external.campaignId : String(external.campaign ?? '').split('/').at(-1);
    if (key) own.set(String(key), { id: row.id, provider, name: row.name });
  }
  return own;
}

/** Form answers of the account's Pages (Meta) or lead forms (Google). A Page or form the sign-in may not read is skipped. */
async function formLeads(account, f) {
  if (account.provider === 'google') return googleLeadSubmissions(f, account.auth, account.accountId).catch(skip);
  const leads = [];
  for (const page of account.pages.slice(0, MAX_PAGES)) {
    const forms = await metaLeadForms(f, page.id, page.accessToken).catch(skip);
    for (const form of forms.slice(0, MAX_FORMS)) leads.push(...await metaFormLeads(f, page.accessToken, form.id).catch(skip));
  }
  return leads;
}

/** Reads one account: lists its outside campaigns, stores their figures and brings in their leads. */
async function syncAccount(pool, account, f, at) {
  const { provider, accountId } = account;
  const listed = provider === 'meta' ? await metaAccountCampaigns(f, account.token, accountId, account.currency) : await googleAccountCampaigns(f, account.auth, accountId);
  const own = await ownCampaigns(pool, provider, accountId);
  const outside = listed.filter((k) => !own.has(k.id));
  for (const k of outside) await withTransaction(pool, async (c) => {
    const [excluded] = await c.execute('SELECT external_id FROM hostinger_ads_exclusions WHERE provider=? AND account_id=? AND external_id=? FOR UPDATE', [provider, accountId, k.id]);
    if (excluded.length) return;
    await c.execute('INSERT INTO hostinger_ads_external_campaigns (id,provider,account_id,external_id,name,status,kind,daily_budget,currency,synced_at) VALUES (?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE name=VALUES(name),status=VALUES(status),kind=VALUES(kind),daily_budget=VALUES(daily_budget),currency=VALUES(currency),synced_at=VALUES(synced_at)', [randomUUID(), provider, accountId, k.id, k.name, k.status, k.kind, k.dailyBudget, account.currency, at]);
  });
  const [stored] = await pool.execute('SELECT id,external_id,name FROM hostinger_ads_external_campaigns WHERE provider = ? AND account_id = ?', [provider, accountId]);
  // A campaign the CRM launched that was listed here in the moment before its launch was recorded is taken out again.
  for (const row of stored.filter((r) => own.has(r.external_id))) {
    await pool.execute('DELETE FROM hostinger_ads_metrics WHERE campaign_id = ?', [row.id]);
    await pool.execute('UPDATE hostinger_ads_leads SET campaign_id = ? WHERE campaign_id = ?', [own.get(row.external_id).id, row.id]);
    await pool.execute('DELETE FROM hostinger_ads_external_campaigns WHERE id = ?', [row.id]);
  }
  const mine = new Map(stored.filter((r) => !own.has(r.external_id)).map((r) => [r.external_id, { id: r.id, provider, name: r.name }]));
  const days = provider === 'meta' ? await metaAccountInsights(f, account.token, accountId) : await googleAccountMetrics(f, account.auth, accountId);
  for (const m of days) {
    const target = mine.get(m.campaignId);
    if (target) await pool.execute('INSERT INTO hostinger_ads_metrics (campaign_id,day,impressions,clicks,spend,results,fetched_at) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE impressions=VALUES(impressions),clicks=VALUES(clicks),spend=VALUES(spend),results=VALUES(results),fetched_at=VALUES(fetched_at)', [target.id, m.day, m.impressions, m.clicks, m.spend, m.results, at]);
  }
  let leads = 0;
  for (const lead of await formLeads(account, f)) {
    const target = mine.get(lead.campaignId) ?? own.get(lead.campaignId);
    if (target && await addAdLead(pool, target, lead)) leads += 1;
  }
  return { campaigns: mine.size, leads };
}

/** Reads the connected ad accounts for outside campaigns. On the timer one account that is due is read per round;
 * `all` reads every account now. A platform refusal is recorded on the account and never stops the others. */
export async function syncExternalCampaigns(pool, { fetch: f }, now = new Date(), { all = false } = {}) {
  let rows, state;
  try {
    [state] = await pool.execute('SELECT provider,account_id,synced_at FROM hostinger_ads_account_sync');
    await pool.execute('SELECT 1 FROM hostinger_ads_external_campaigns LIMIT 1');
    await pool.execute('SELECT 1 FROM hostinger_ads_exclusions LIMIT 1');
    rows = await accountRows(pool);
  } catch (error) { if (adsTableMissing(error)) return { ready: false, accounts: [] }; throw error; }
  const lastOf = (row) => { const s = state.find((x) => x.provider === row.provider && x.account_id === row.account_id); return s ? new Date(socialIso(s.synced_at)).getTime() : 0; };
  const due = rows.filter((row) => !row.needs_reconnect && (all || now.getTime() - lastOf(row) >= EVERY_MINUTES * 60000)).toSorted((a, b) => lastOf(a) - lastOf(b)).slice(0, all ? rows.length : 1);
  const at = socialSqlDate(now.toISOString()), accounts = [];
  for (const row of due) {
    const note = (reason, campaigns) => pool.execute('INSERT INTO hostinger_ads_account_sync (provider,account_id,synced_at,last_error,campaigns) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE synced_at=VALUES(synced_at),last_error=VALUES(last_error),campaigns=IF(VALUES(last_error) IS NULL,VALUES(campaigns),campaigns)', [row.provider, row.account_id, at, reason, campaigns]);
    try {
      const account = await adsAccount(pool, row.provider, f, row.account_id);
      const done = await syncAccount(pool, account, f, at);
      await note(null, done.campaigns);
      await noteAdsSync(pool, row.provider, null, row.account_id);
      accounts.push({ provider: row.provider, accountId: row.account_id, ok: true, ...done });
    } catch (error) {
      const reason = error instanceof AdsError ? error.category : error?.message === 'ads-token-missing' ? 'not-connected' : null;
      if (!reason) throw error;
      await note(reason, 0);
      if (error instanceof AdsError) await noteAdsSync(pool, row.provider, reason, row.account_id);
      console.error('hostinger ads outside sync:', row.provider, reason);
      accounts.push({ provider: row.provider, accountId: row.account_id, ok: false, reason });
    }
  }
  return { ready: true, accounts };
}

/** Outside campaigns with their figures, for the list (everything stored) or the report (the chosen days).
 * `range`: { from, to } as days and { leadFrom, leadTo } as SQL times. Empty before the tables are imported. */
export async function externalCampaigns(c, range = null) {
  const r = range ?? { from: '1000-01-01', to: '9999-12-31', leadFrom: '1000-01-01 00:00:00', leadTo: '9999-12-31 00:00:00' };
  try {
    const [rows] = await c.execute(`SELECT k.id,k.provider,k.account_id,k.name,k.status,k.kind,k.daily_budget,k.currency,k.synced_at,
      (SELECT COALESCE(SUM(m.impressions),0) FROM hostinger_ads_metrics m WHERE m.campaign_id=k.id AND m.day BETWEEN ? AND ?) impressions,
      (SELECT COALESCE(SUM(m.clicks),0) FROM hostinger_ads_metrics m WHERE m.campaign_id=k.id AND m.day BETWEEN ? AND ?) clicks,
      (SELECT COALESCE(SUM(m.spend),0) FROM hostinger_ads_metrics m WHERE m.campaign_id=k.id AND m.day BETWEEN ? AND ?) spend,
      (SELECT COALESCE(SUM(m.results),0) FROM hostinger_ads_metrics m WHERE m.campaign_id=k.id AND m.day BETWEEN ? AND ?) results,
      (SELECT MAX(m.fetched_at) FROM hostinger_ads_metrics m WHERE m.campaign_id=k.id) read_at,
      (SELECT COUNT(*) FROM hostinger_ads_leads l WHERE l.campaign_id=k.id AND l.created_at >= ? AND l.created_at < ?) leads,
      (SELECT COALESCE(SUM(q.amount),0) FROM payment_requests q WHERE q.status='confirmed' AND q.confirmed_at >= ? AND q.confirmed_at < ? AND q.lead_id IN (SELECT l.lead_id FROM hostinger_ads_leads l WHERE l.campaign_id=k.id)) revenue
      FROM hostinger_ads_external_campaigns k ORDER BY k.status, k.name LIMIT 500`, [r.from, r.to, r.from, r.to, r.from, r.to, r.from, r.to, r.leadFrom, r.leadTo, r.leadFrom, r.leadTo]);
    const names = new Map((await accountRows(c)).map((a) => [`${a.provider}|${a.account_id}`, a.account_name]));
    return rows.map((k) => ({ id: k.id, provider: k.provider, accountId: k.account_id, accountName: names.get(`${k.provider}|${k.account_id}`) ?? null, name: k.name, status: k.status, kind: k.kind, currency: k.currency, dailyBudget: Number(k.daily_budget ?? 0), syncedAt: socialIso(k.synced_at), impressions: Number(k.impressions), clicks: Number(k.clicks), spend: Number(k.spend), leads: Number(k.leads), conversions: k.read_at ? Number(k.results) : null, revenue: Math.round(Number(k.revenue) * 100) / 100 }));
  } catch (error) { if (adsTableMissing(error)) return []; throw error; }
}
