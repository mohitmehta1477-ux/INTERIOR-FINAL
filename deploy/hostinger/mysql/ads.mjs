/** Node-only: ad campaigns inside Social Media & Marketing. A campaign belongs to one Marketing task of the "Ad campaign"
 * work type: the assigned employee prepares it, the task goes through the usual review, and only after approval can the
 * reviewer launch, pause or resume it at Meta or Google. Who sees and does what follows the same HRMS rules as every task. */
import {supervise} from './growth-jobs.mjs';
import { randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withTransaction } from './transaction.mjs';
import { socialEvent, socialIso, socialNotify, socialPermissions, socialScope, socialSqlDate, socialTask, socialVisible } from './social.mjs';
import { socialFileBlob, socialFileSource } from './social-media.mjs';
import { indiaDay } from './social-insights.mjs';
import { AD_IMAGE_MAX_BYTES, AD_IMAGE_MIMES, AD_WORK_TYPE, KEYWORD_MATCHES, META_CATEGORIES, META_CTAS, campaignProblems, canEditCampaign, canRunCampaign, launchStale, providerName } from './ads-rules.mjs';
import { adCampaignOf, adsTableMissing, isAdTask } from './ads-task.mjs';
import { adsAccount, noteAdsSync, renewAdsTokens } from './ads-connect.mjs';
import { accountRows } from './ads-accounts.mjs';
import { addAdLead, externalCampaigns, syncExternalCampaigns } from './ads-external.mjs';
import { decryptCredentials } from './social-credentials.mjs';
import { budgetRequests, canDecideBudget, canRequestBudget } from './ads-budget.mjs';
import { adChoices, AdsError, googleCreateSearchCampaign, googleLocations, googleMetrics, googleSetStatus, metaCreateCampaign, metaFormLeads, metaInsights, metaLeadForms, metaLocations, metaSetStatus } from './ads-platforms.mjs';

const uuid = z.string().uuid();
/** Who sees campaigns created outside the CRM: they hang off no task and no reporting line. */
const seesOutside = (a) => Boolean(a.superAdmin || a.head);
const day = z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal('')]);
const refuse = (code) => { throw new Error(code); };
const location = z.object({ id: z.string().trim().min(1).max(60), name: z.string().trim().min(1).max(200), country: z.string().trim().max(2).default('') }).strict();
const lines = (max, length) => z.array(z.string().trim().max(length)).max(max).transform((list) => [...new Set(list.filter(Boolean))]);
/** `accountId` names the ad account the campaign runs from; empty means the platform's first connected account. */
const ids = z.string().trim().regex(/^(?:[0-9]{1,25}(?:,[0-9]{1,25}){0,19})?$/);
const advanced = z.object({
  interests:ids.optional(), audiences:ids.optional(), exclude:ids.optional(), placement:z.enum(['','facebook','instagram','reels','stories']).optional(),
  video:z.string().regex(/^\d{0,30}$/).optional(), post:z.string().regex(/^(?:\d+_\d+)?$/).optional(), cards:z.array(uuid).max(9).optional(),
  secondAudience:ids.optional(),secondPercent:z.number().int().min(10).max(90).optional(),variant:z.string().trim().max(2000).optional(), phone:z.string().regex(/^\d{0,15}$/).optional(),contact:z.enum(['','whatsapp','call']).optional(),
  negative:z.string().max(3000).optional(),bid:z.enum(['','conversions','value']).optional(), channel:z.enum(['','display','pmax']).optional(),
  landscape:ids.optional(), square:ids.optional(), logo:ids.optional(), business:z.string().max(25).optional(),longTitle:z.string().max(90).optional(),
  costs:z.number().nonnegative().max(100000000).optional(),dayLimit:z.number().nonnegative().max(100000000).optional(),monthLimit:z.number().nonnegative().max(100000000).optional(),maxCpl:z.number().nonnegative().max(100000000).optional(),pause:z.boolean().optional()
}).strict();
const common = { advanced:advanced.optional(), accountId: z.string().trim().max(100).default(''), name: z.string().trim().max(120), dailyBudget: z.number().finite().min(0).max(10000000), startDate: day, endDate: day, locations: z.array(location).max(10), landingUrl: z.string().trim().max(1000), useEnquiryForm: z.boolean() };
/** A draft may be saved unfinished; `campaignProblems` says what is still missing before it can be submitted. */
const draftShape = z.discriminatedUnion('provider', [
  z.object({ provider: z.literal('meta'), ...common, objective: z.enum(['leads', 'traffic']), specialCategory: z.enum(['', ...META_CATEGORIES]), pageId: z.string().trim().max(60), leadFormId: z.string().trim().max(60), leadFormName: z.string().trim().max(200), ageMin: z.number().int().min(18).max(65), ageMax: z.number().int().min(18).max(65), gender: z.enum(['all', 'male', 'female']), primaryText: z.string().trim().max(2000), headline: z.string().trim().max(60), description: z.string().trim().max(60), cta: z.enum(META_CTAS), imageFileId: z.union([uuid, z.literal('')]) }).strict(),
  z.object({ provider: z.literal('google'), ...common, headlines: lines(15, 30), descriptions: lines(4, 90), keywords: lines(50, 80), keywordMatch: z.enum(KEYWORD_MATCHES), notPolitical: z.boolean() }).strict(),
]);
const parseDraft = (text) => { try { const d = JSON.parse(text); return d && typeof d === 'object' ? d : null; } catch { return null; } };
const enquiryLink = (origin, code) => `${origin}/enquiry?ad=${code}`;
const failure = (error) => (error instanceof AdsError ? { reason: error.category, detail: error.detail } : null);

async function totalsOf(c, campaignId) {
  const [rows] = await c.execute('SELECT COALESCE(SUM(impressions),0) impressions,COALESCE(SUM(clicks),0) clicks,COALESCE(SUM(spend),0) spend,COALESCE(SUM(results),0) results FROM hostinger_ads_metrics WHERE campaign_id = ?', [campaignId]);
  const [leads] = await c.execute('SELECT COUNT(*) n FROM hostinger_ads_leads WHERE campaign_id = ?', [campaignId]);
  return { impressions: Number(rows[0].impressions), clicks: Number(rows[0].clicks), spend: Number(rows[0].spend), results: Number(rows[0].results), leads: Number(leads[0].n) };
}

/** The campaign of one task as its window shows it, with what this person may do. `adTask` is false for any other task. */
export async function adCampaign(pool, token, input, { origin }, now = new Date()) {
  const { taskId } = z.object({ taskId: uuid }).strict().parse(input);
  const a = await socialScope(pool, token);
  const t = await socialTask(pool, a, taskId);
  if (!await isAdTask(pool, t.id)) return { adTask: false };
  try {
    const row = await adCampaignOf(pool, t.id);
    const perms = socialPermissions(a, t);
    const draft = row ? parseDraft(row.details) : null;
    const accounts = (await accountRows(pool)).map((account) => {
      let pages = [];
      if (account.provider === 'meta') { try { pages = (decryptCredentials(account.encrypted_credentials).pages ?? []).map((p) => ({ id: p.id, name: p.name })); } catch { pages = []; } }
      return { provider: account.provider, accountId: account.account_id, accountName: account.account_name, currency: account.currency, needsReconnect: Boolean(account.needs_reconnect), ...(account.provider === 'meta' ? { pages } : {}) };
    });
    // Pages of the Meta account this campaign runs from (the first one until another is chosen).
    const metas = accounts.filter((account) => account.provider === 'meta');
    const pages = (metas.find((account) => account.accountId === draft?.accountId) ?? metas[0])?.pages ?? [];
    const [images] = await pool.execute(`SELECT f.id,f.name FROM hostinger_social_files f WHERE f.task_id = ? AND f.mime IN (${AD_IMAGE_MIMES.map(() => '?').join(',')}) ORDER BY f.created_at DESC LIMIT 60`, [t.id, ...AD_IMAGE_MIMES]);
    const budgetRequest = row ? (await budgetRequests(pool, [row.id]))[0] ?? null : null;
    const state = { manager: perms.manager, taskStatus: t.status, campaignStatus: row?.status, stale: row ? launchStale(socialIso(row.updated_at), now) : false };
    return {
      adTask: true, ready: true, taskId: t.id, taskStatus: t.status,
      campaign: row ? { id: row.id, provider: row.provider, name: row.name, status: row.status, draft, link: draft?.useEnquiryForm ? enquiryLink(origin, row.code) : draft?.landingUrl || null, currency: row.currency, launchedAt: socialIso(row.launched_at), lastError: row.last_error ?? null, lastErrorDetail: row.last_error_detail ?? null, syncedAt: socialIso(row.synced_at), totals: await totalsOf(pool, row.id) } : null,
      problems: draft ? campaignProblems(draft, row.status === 'draft' ? indiaDay(now) : null) : ['Prepare the campaign.'],
      canEdit: canEditCampaign({ employee: perms.employee, taskStatus: t.status, campaignStatus: row?.status }),
      isAssignee: perms.employee,
      budgetRequest,
      can: { requestBudget: Boolean(row) && !budgetRequest && canRequestBudget({ employee: perms.employee, manager: perms.manager, taskStatus: t.status, campaignStatus: row.status }), decideBudget: Boolean(budgetRequest) && canDecideBudget({ manager: perms.manager, requestedBy: budgetRequest.requestedBy, actorId: a.id }), launch: Boolean(row) && canRunCampaign('launch', state), pause: Boolean(row) && canRunCampaign('pause', state), resume: Boolean(row) && canRunCampaign('resume', state) },
      accounts, pages, images: images.map((f) => ({ id: f.id, name: f.name })),
    };
  } catch (error) {
    if (adsTableMissing(error)) return { adTask: true, ready: false };
    throw error;
  }
}

/** The assigned employee saves the campaign they are preparing. Nothing is sent to Meta or Google here. */
export async function saveAdCampaign(pool, token, input) {
  const d = z.object({ taskId: uuid, draft: draftShape }).strict().parse(input);
  return withTransaction(pool, async (c) => {
    const a = await socialScope(c, token);
    const t = await socialTask(c, a, d.taskId, true);
    if (!await isAdTask(c, t.id)) refuse('ads-not-ad-task');
    const row = await adCampaignOf(c, t.id, true);
    if (!canEditCampaign({ employee: socialPermissions(a, t).employee, taskStatus: t.status, campaignStatus: row?.status })) refuse('ads-edit-refused');
    if (d.draft.provider === 'meta' && d.draft.imageFileId) {
      const [files] = await c.execute('SELECT mime FROM hostinger_social_files WHERE id = ? AND task_id = ?', [d.draft.imageFileId, t.id]);
      if (!files[0] || !AD_IMAGE_MIMES.includes(files[0].mime)) refuse('ads-image-invalid');
    }
    for(const id of d.draft.advanced?.cards??[]){
      const [files]=await c.execute('SELECT mime FROM hostinger_social_files WHERE id=? AND task_id=?',[id,t.id]);
      if(!AD_IMAGE_MIMES.includes(files[0]?.mime)) refuse('ads-image-invalid');
    }
    const details = JSON.stringify(d.draft);
    if (row) await c.execute('UPDATE hostinger_ads_campaigns SET provider=?,name=?,details=?,updated_at=UTC_TIMESTAMP(6) WHERE id = ?', [d.draft.provider, d.draft.name, details, row.id]);
    else {
      await c.execute('INSERT INTO hostinger_ads_campaigns (id,task_id,code,provider,name,details,created_by) VALUES (?,?,?,?,?,?,?)', [randomUUID(), t.id, `a${randomBytes(6).toString('hex').slice(1)}`, d.draft.provider, d.draft.name, details, a.id]);
      await socialEvent(c, a, t.id, 'ad_campaign_prepared', `${providerName(d.draft.provider)}: ${d.draft.name}`);
    }
    return { saved: true, problems: campaignProblems(d.draft, indiaDay(new Date())) };
  });
}

/** Lead forms of a Page, or places matching what was typed, read from the platform for the person preparing or reviewing the campaign. */
export async function adsOptions(pool, token, input, { fetch: f }) {
  const d = z.discriminatedUnion('kind', [
    z.object({kind:z.literal('choices'),source:z.enum(['interests','audiences','videos','posts','images']),provider:z.enum(['meta','google']),taskId:uuid,q:z.string().trim().max(80).default(''),pageId:z.string().max(60).optional(),accountId:z.string().max(100).optional()}).strict(),
    z.object({ kind: z.literal('forms'), taskId: uuid, pageId: z.string().trim().min(1).max(60), accountId: z.string().trim().max(100).optional() }).strict(),
    z.object({ kind: z.literal('locations'), taskId: uuid, provider: z.enum(['meta', 'google']), q: z.string().trim().min(2).max(80), accountId: z.string().trim().max(100).optional() }).strict(),
  ]).parse(input);
  const a = await socialScope(pool, token);
  const t = await socialTask(pool, a, d.taskId);
  if (!await isAdTask(pool, t.id)) refuse('ads-not-ad-task');
  const name = d.kind === 'forms' ? 'meta' : d.provider;
  try {
    const account = await adsAccount(pool, name, f, d.accountId || null);
    if (!account) refuse('ads-account-missing');
    if(d.kind==='choices')return {ok:true,items:await adChoices(f,account,d)};
    if (d.kind === 'locations') return { ok: true, items: name === 'meta' ? await metaLocations(f, account.token, d.q) : await googleLocations(f, account.auth, d.q) };
    const page = account.pages.find((p) => p.id === d.pageId);
    if (!page) refuse('permission-denied');
    return { ok: true, items: await metaLeadForms(f, page.id, page.accessToken) };
  } catch (error) {
    const known = failure(error);
    if (!known) throw error;
    await noteAdsSync(pool, name, known.reason, d.accountId || null);
    return { ok: false, items: [], ...known };
  }
}

async function imageBytes(c, fileId, taskId) {
  const source = await socialFileSource(c, fileId, taskId);
  if (!source || !AD_IMAGE_MIMES.includes(source.mime) || source.size > AD_IMAGE_MAX_BYTES) refuse('ads-image-invalid');
  return Buffer.from(await (await socialFileBlob(source)).arrayBuffer()).toString('base64');
}

/** Sends the approved campaign to the platform (paused) and then switches it on. Returns the IDs the platform gave. */
async function createAtProvider(pool, row, draft, account, link, f, now) {
  const have = parseDraft(row.external ?? '') ?? {};
  const today = indiaDay(now);
  const dates = { startDate: draft.startDate > today ? draft.startDate : today, endDate: draft.endDate || '' };
  if (row.provider === 'meta') {
    const keep = (ids) => pool.execute('UPDATE hostinger_ads_campaigns SET external = ? WHERE id = ?', [JSON.stringify({ ...ids, accountId: account.accountId }), row.id]);
    const ids = await metaCreateCampaign(f, { token: account.token, accountId: account.accountId, currency: account.currency }, { ...draft, ...dates, link }, have.accountId === account.accountId ? have : {}, keep, (id=draft.imageFileId) => imageBytes(pool, id, row.task_id));
    await metaSetStatus(f, account.token, ids.campaignId, true);
    return { ...ids, accountId: account.accountId };
  }
  let campaign = have.accountId === account.accountId ? have.campaign : null;
  if (!campaign) {
    campaign = await googleCreateSearchCampaign(f, account.auth, account.accountId, { ...draft, ...dates, link, stamp: row.code });
    await pool.execute('UPDATE hostinger_ads_campaigns SET external = ? WHERE id = ?', [JSON.stringify({ campaign, accountId: account.accountId }), row.id]);
  }
  await googleSetStatus(f, account.auth, account.accountId, campaign, true);
  return { campaign, accountId: account.accountId };
}

const DONE = { launch: ['active', 'ad_launched', 'Ad campaign launched'], pause: ['paused', 'ad_paused', 'Ad campaign paused'], resume: ['active', 'ad_resumed', 'Ad campaign resumed'] };

/** Launch, pause or resume. Refused for everyone but the task's reviewer, and refused before the task is approved.
 * A platform refusal is an answer, not an error: { ok: false, reason, detail } and the campaign shows why. */
export async function runAdCampaign(pool, token, input, { origin, fetch: f }, now = new Date()) {
  const d = z.object({ taskId: uuid, op: z.enum(['launch', 'pause', 'resume']) }).strict().parse(input);
  const begun = await withTransaction(pool, async (c) => {
    const a = await socialScope(c, token);
    const t = await socialTask(c, a, d.taskId, true);
    const row = await adCampaignOf(c, t.id, true);
    if (!row || !canRunCampaign(d.op, { manager: socialPermissions(a, t).manager, taskStatus: t.status, campaignStatus: row.status, stale: launchStale(socialIso(row.updated_at), now) })) refuse('ads-run-refused');
    const draft = parseDraft(row.details);
    if (d.op === 'launch') {
      if (campaignProblems(draft, null).length) refuse('ads-incomplete');
      if (draft.endDate && draft.endDate < indiaDay(now)) refuse('ads-ended');
    }
    const external = parseDraft(row.external ?? '');
    // A launch goes to the account chosen in the campaign (or the platform's first); pause and resume go to the account it runs in.
    const wanted = d.op === 'launch' ? draft.accountId || null : external?.accountId;
    const found = d.op === 'launch' || wanted ? (await accountRows(c, row.provider, wanted))[0] : null;
    if (!found) refuse('ads-account-missing');
    if (d.op === 'launch') await c.execute("UPDATE hostinger_ads_campaigns SET status='launching',last_error=NULL,last_error_detail=NULL,updated_at=UTC_TIMESTAMP(6) WHERE id = ?", [row.id]);
    return { a, t, row, draft, external, accountId: found.account_id };
  });
  const { a, t, row, draft, accountId } = begun;
  const [status, action, title] = DONE[d.op];
  try {
    const account = await adsAccount(pool, row.provider, f, accountId);
    if (!account) refuse('ads-account-missing');
    let external = begun.external;
    if (d.op === 'launch') external = await createAtProvider(pool, row, draft, account, draft.useEnquiryForm ? enquiryLink(origin, row.code) : draft.landingUrl, f, now);
    else if (row.provider === 'meta') await metaSetStatus(f, account.token, external.campaignId, d.op === 'resume');
    else await googleSetStatus(f, account.auth, account.accountId, external.campaign, d.op === 'resume');
    await withTransaction(pool, async (c) => {
      await c.execute(`UPDATE hostinger_ads_campaigns SET status=?,external=?,currency=?,last_error=NULL,last_error_detail=NULL,updated_at=UTC_TIMESTAMP(6)${d.op === 'launch' ? ',launched_by=?,launched_at=UTC_TIMESTAMP(6)' : ''} WHERE id = ?`, [status, JSON.stringify(external), account.currency, ...(d.op === 'launch' ? [a.id] : []), row.id]);
      await socialEvent(c, a, t.id, action, row.name);
      if (t.assignee_id !== a.id) await socialNotify(c, t.assignee_id, title, row.name);
      await noteAdsSync(c, row.provider, null, accountId);
    });
    return { ok: true, status };
  } catch (error) {
    const known = failure(error);
    // Only a launch changes what is stored when it fails; a failed pause leaves the campaign running, as it is at the platform.
    if (d.op === 'launch') await pool.execute("UPDATE hostinger_ads_campaigns SET status='failed',last_error=?,last_error_detail=?,updated_at=UTC_TIMESTAMP(6) WHERE id = ?", [known?.reason ?? 'refused', known?.detail || null, row.id]);
    if (!known) throw error;
    await noteAdsSync(pool, row.provider, known.reason, accountId);
    if (d.op === 'launch') await withTransaction(pool, (c) => socialEvent(c, a, t.id, 'ad_launch_failed', known.detail || known.reason));
    return { ok: false, ...known };
  }
}

/** Every ad task this person may open, with its campaign and figures. An employee sees their own. */
export async function adCampaigns(pool, token) {
  const a = await socialScope(pool, token);
  const scope = socialVisible(a);
  try {
    const [rows] = await pool.execute(`SELECT t.id task_id,t.title,t.status task_status,t.deadline,t.assignee_id,p.full_name assignee,k.id,k.provider,k.name,k.status,k.currency,k.details,k.launched_at,k.last_error,k.synced_at,
      (SELECT COALESCE(SUM(m.impressions),0) FROM hostinger_ads_metrics m WHERE m.campaign_id=k.id) impressions,
      (SELECT COALESCE(SUM(m.clicks),0) FROM hostinger_ads_metrics m WHERE m.campaign_id=k.id) clicks,
      (SELECT COALESCE(SUM(m.spend),0) FROM hostinger_ads_metrics m WHERE m.campaign_id=k.id) spend,
      (SELECT COUNT(*) FROM hostinger_ads_leads l WHERE l.campaign_id=k.id) leads
      FROM hostinger_social_tasks t JOIN hostinger_social_task_types ty ON ty.task_id=t.id AND ty.work_type=?
      LEFT JOIN hostinger_ads_campaigns k ON k.task_id=t.id LEFT JOIN profiles p ON p.id=t.assignee_id
      WHERE ${scope.where} ORDER BY t.created_at DESC LIMIT 300`, [AD_WORK_TYPE, ...scope.values]);
    const accounts = await accountRows(pool);
    const waiting = await budgetRequests(pool, rows.filter((r) => r.id).map((r) => r.id));
    return {
      ready: true, canManage: a.manager, userId: a.id,
      accounts: accounts.map((account) => ({ provider: account.provider, accountId: account.account_id, accountName: account.account_name, needsReconnect: Boolean(account.needs_reconnect) })),
      // Campaigns made directly at Meta or Google belong to no task, so only the Head and the Super Admin see them.
      external: seesOutside(a) ? await externalCampaigns(pool) : [],
      campaigns: rows.map((r) => {
        const draft = r.details ? parseDraft(r.details) : null;
        return { taskId: r.task_id, taskTitle: r.title, taskStatus: r.task_status, deadline: socialIso(r.deadline), assigneeId: r.assignee_id, assignee: r.assignee ?? null, prepared: Boolean(r.id), provider: r.provider ?? null, name: r.name ?? '', status: r.status ?? 'not_prepared', currency: r.currency ?? '', dailyBudget: Number(draft?.dailyBudget ?? 0), startDate: draft?.startDate ?? '', endDate: draft?.endDate ?? '', launchedAt: socialIso(r.launched_at), lastError: r.last_error ?? null, syncedAt: socialIso(r.synced_at), impressions: Number(r.impressions ?? 0), clicks: Number(r.clicks ?? 0), spend: Number(r.spend ?? 0), leads: Number(r.leads ?? 0), budgetRequest: waiting.find((w) => w.campaignId === r.id) ?? null };
      }),
    };
  } catch (error) {
    if (adsTableMissing(error)) return { ready: false, canManage: a.manager, userId: a.id, accounts: [], external: [], campaigns: [] };
    throw error;
  }
}

const sum = (list, key) => list.reduce((total, c) => total + c[key], 0);
const report = z.object({ from: day.optional(), to: day.optional() }).strict();
/** Ad figures for the Marketing report: spend, impressions, clicks and Lead Desk leads per campaign for the chosen days (India time).
 * Head and Manager only; a Manager sees the campaigns of their reporting line. */
export async function adsReport(pool, token, input, now = new Date()) {
  const d = report.parse(input ?? {});
  const a = await socialScope(pool, token);
  if (!a.manager) refuse('permission-denied');
  const to = d.to || indiaDay(now), from = d.from || indiaDay(new Date(now.getTime() - 29 * 86400000));
  if (from > to) refuse('social-dates-invalid');
  const scope = socialVisible(a);
  try {
    const leadFrom = socialSqlDate(new Date(`${from}T00:00:00+05:30`).toISOString()), leadTo = socialSqlDate(new Date(new Date(`${to}T00:00:00+05:30`).getTime() + 86400000).toISOString());
    const [rows] = await pool.execute(`SELECT k.id,k.task_id,k.provider,k.name,k.status,k.currency,p.full_name assignee,
      (SELECT COALESCE(SUM(m.impressions),0) FROM hostinger_ads_metrics m WHERE m.campaign_id=k.id AND m.day BETWEEN ? AND ?) impressions,
      (SELECT COALESCE(SUM(m.clicks),0) FROM hostinger_ads_metrics m WHERE m.campaign_id=k.id AND m.day BETWEEN ? AND ?) clicks,
      (SELECT COALESCE(SUM(m.spend),0) FROM hostinger_ads_metrics m WHERE m.campaign_id=k.id AND m.day BETWEEN ? AND ?) spend,
      (SELECT COUNT(*) FROM hostinger_ads_leads l WHERE l.campaign_id=k.id AND l.created_at >= ? AND l.created_at < ?) leads,
      (SELECT COALESCE(SUM(m.results),0) FROM hostinger_ads_metrics m WHERE m.campaign_id=k.id AND m.day BETWEEN ? AND ?) results,
      (SELECT MAX(m.fetched_at) FROM hostinger_ads_metrics m WHERE m.campaign_id=k.id) read_at,
      (SELECT COALESCE(SUM(q.amount),0) FROM payment_requests q WHERE q.status='confirmed' AND q.confirmed_at >= ? AND q.confirmed_at < ? AND q.lead_id IN (SELECT l.lead_id FROM hostinger_ads_leads l WHERE l.campaign_id=k.id)) revenue,k.details,k.synced_at
      FROM hostinger_ads_campaigns k JOIN hostinger_social_tasks t ON t.id=k.task_id LEFT JOIN profiles p ON p.id=t.assignee_id
      WHERE k.launched_at IS NOT NULL AND ${scope.where} ORDER BY k.launched_at DESC LIMIT 300`, [from, to, from, to, from, to, leadFrom, leadTo, from, to, leadFrom, leadTo, ...scope.values]);
    // Conversions are what the platform itself reported; a campaign whose figures were never read says so (null), never zero.
    // Revenue is payments Finance confirmed in these days for leads this campaign brought into Lead Desk.
    const mine = rows.map((r) => ({ taskId: r.task_id, provider: r.provider, name: r.name, status: r.status, currency: r.currency, assignee: r.assignee ?? null, dailyBudget: Number(parseDraft(r.details)?.dailyBudget ?? 0), impressions: Number(r.impressions), clicks: Number(r.clicks), spend: Number(r.spend), leads: Number(r.leads), conversions: r.read_at ? Number(r.results) : null, revenue: Math.round(Number(r.revenue) * 100) / 100, syncedAt: socialIso(r.synced_at) }));
    const outside = seesOutside(a) ? (await externalCampaigns(pool, { from, to, leadFrom, leadTo })).map((k) => ({ taskId: `outside:${k.id}`, outside: true, account: k.accountName, provider: k.provider, name: k.name, status: k.status, currency: k.currency, assignee: null, dailyBudget: k.dailyBudget, impressions: k.impressions, clicks: k.clicks, spend: k.spend, leads: k.leads, conversions: k.conversions, revenue: k.revenue, syncedAt: k.syncedAt })) : [];
    const campaigns = [...mine, ...outside];
    // Spend is added up per currency: an ad account in dollars is never mixed into rupees.
    const totals = [...new Set(campaigns.map((c) => `${c.provider}|${c.currency}`))].map((key) => { const [provider, currency] = key.split('|'); const list = campaigns.filter((c) => c.provider === provider && c.currency === currency); return { provider, currency, campaigns: list.length, impressions: sum(list, 'impressions'), clicks: sum(list, 'clicks'), spend: Math.round(sum(list, 'spend') * 100) / 100, leads: sum(list, 'leads'), dailyBudget: sum(list.filter((c) => c.status === 'active'), 'dailyBudget'), conversions: list.some((c) => c.conversions !== null) ? list.reduce((total, c) => total + (c.conversions ?? 0), 0) : null, revenue: Math.round(sum(list, 'revenue') * 100) / 100 }; });
    const ids = [...rows.map((r) => r.id), ...outside.map((r) => r.taskId.slice(8))];
    const trends = await dailyAdFigures(pool, ids, { from, to, leadFrom, leadTo });
    return { ready: true, from, to, totals, campaigns, trends };
  } catch (error) {
    if (adsTableMissing(error)) return { ready: false, from, to, totals: [], campaigns: [] };
    throw error;
  }
}

/** Reads one campaign's figures back from its platform and, for a Meta lead campaign, brings its new leads into Lead Desk. */
async function syncCampaign(pool, row, account, f, now) {
  const external = parseDraft(row.external ?? '');
  const days = row.provider === 'meta' ? await metaInsights(f, account.token, external.campaignId) : await googleMetrics(f, account.auth, account.accountId, external.campaign);
  const at = socialSqlDate(now.toISOString());
  for (const m of days) await pool.execute('INSERT INTO hostinger_ads_metrics (campaign_id,day,impressions,clicks,spend,results,fetched_at) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE impressions=VALUES(impressions),clicks=VALUES(clicks),spend=VALUES(spend),results=VALUES(results),fetched_at=VALUES(fetched_at)', [row.id, m.day, m.impressions, m.clicks, m.spend, m.results, at]);
  let leads = 0;
  const draft = parseDraft(row.details);
  if (row.provider === 'meta' && draft?.objective === 'leads' && external.adId) {
    const page = account.pages.find((p) => p.id === draft.pageId);
    if (page) for (const lead of await metaFormLeads(f, page.accessToken, draft.leadFormId)) if ((lead.adId === external.adId || (external.variantId && lead.adId===external.variantId)) && await addAdLead(pool, row, lead)) leads += 1;
  }
  await supervise(pool,row,account,external,f,now,draft?.advanced);
  await pool.execute('UPDATE hostinger_ads_campaigns SET synced_at = ? WHERE id = ?', [at, row.id]);
  return { leads };
}

async function syncRows(pool, rows, f, now) {
  const accounts = new Map(), results = [];
  for (const row of rows) {
    // Each campaign is read from the account it runs in.
    const accountId = parseDraft(row.external ?? '')?.accountId ?? null, key = `${row.provider}|${accountId}`;
    try {
      if (!accounts.has(key)) accounts.set(key, accountId ? await adsAccount(pool, row.provider, f, accountId) : null);
      const account = accounts.get(key);
      if (!account) { results.push({ id: row.id, ok: false, reason: 'not-connected' }); continue; }
      const done = await syncCampaign(pool, row, account, f, now);
      await noteAdsSync(pool, row.provider, null, accountId);
      results.push({ id: row.id, ok: true, leads: done.leads });
    } catch (error) {
      const known = failure(error);
      if (!known && error?.message !== 'ads-token-missing') throw error;
      const reason = known?.reason ?? 'not-connected';
      if (known) await noteAdsSync(pool, row.provider, reason, accountId);
      // A campaign whose platform refuses is tried again at the next round, not every minute.
      await pool.execute('UPDATE hostinger_ads_campaigns SET synced_at = ? WHERE id = ?', [socialSqlDate(now.toISOString()), row.id]);
      console.error('hostinger ads sync:', row.provider, reason);
      results.push({ id: row.id, ok: false, reason });
    }
  }
  return results;
}

/** Head / Manager: read the figures and new leads of the campaigns they may see right now. */
export async function refreshAds(pool, token, { fetch: f }, now = new Date()) {
  const a = await socialScope(pool, token);
  if (!a.manager) refuse('permission-denied');
  const scope = socialVisible(a);
  const [rows] = await pool.execute(`SELECT k.* FROM hostinger_ads_campaigns k JOIN hostinger_social_tasks t ON t.id=k.task_id WHERE k.status IN ('active','paused') AND ${scope.where} ORDER BY k.synced_at LIMIT 20`, scope.values);
  const campaigns = await syncRows(pool, rows, f, now);
  // The Head and the Super Admin also read every connected account for campaigns made outside the CRM.
  const outside = seesOutside(a) ? await syncExternalCampaigns(pool, { fetch: f }, now, { all: true }) : { accounts: [] };
  return { campaigns, accounts: outside.accounts };
}

/** On the one-minute timer: running campaigns are read every ten minutes (so ad leads reach Lead Desk quickly), paused ones every six hours. */
export async function runAdsJobs(pool, { fetch: f }, now = new Date()) {
  try {
    await renewAdsTokens(pool, { fetch: f, now });
    const at = socialSqlDate(now.toISOString());
    const [rows] = await pool.execute("SELECT * FROM hostinger_ads_campaigns WHERE (status='active' AND (synced_at IS NULL OR synced_at < TIMESTAMPADD(MINUTE,-10,?))) OR (status='paused' AND (synced_at IS NULL OR synced_at < TIMESTAMPADD(HOUR,-6,?))) ORDER BY synced_at LIMIT 5", [at, at]);
    const campaigns = await syncRows(pool, rows, f, now);
    const outside = await syncExternalCampaigns(pool, { fetch: f }, now);
    return { ready: true, campaigns, accounts: outside.accounts };
  } catch (error) {
    if (adsTableMissing(error)) return { ready: false, campaigns: [] };
    throw error;
  }
}

/** Use only the IDs already authorised for this exact report, including outside campaigns for Heads only. */
async function dailyAdFigures(pool, ids, { from, to, leadFrom, leadTo }) {
  if (!ids.length) return [];
  const marks = ids.map(() => '?').join(',');
  const [entries] = await pool.execute(`
    SELECT m.day AS report_day, k.currency, SUM(m.spend) AS spent, NULL AS lead_count
    FROM hostinger_ads_metrics m JOIN (
      SELECT id,currency FROM hostinger_ads_campaigns WHERE id IN (${marks})
      UNION ALL SELECT id,currency FROM hostinger_ads_external_campaigns WHERE id IN (${marks})
    ) k ON k.id=m.campaign_id WHERE m.day BETWEEN ? AND ? GROUP BY m.day,k.currency
    UNION ALL
    SELECT DATE(TIMESTAMPADD(MINUTE,330,l.created_at)), NULL, NULL, COUNT(*)
    FROM hostinger_ads_leads l WHERE l.campaign_id IN (${marks}) AND l.created_at>=? AND l.created_at<?
    GROUP BY DATE(TIMESTAMPADD(MINUTE,330,l.created_at)) ORDER BY report_day`, [...ids,...ids,from,to,...ids,leadFrom,leadTo]);
  return entries.map((e) => ({ day: e.report_day instanceof Date ? e.report_day.toISOString().slice(0,10) : String(e.report_day).slice(0,10), currency: e.currency, spend: e.spent === null ? null : Number(e.spent), leads: e.lead_count === null ? null : Number(e.lead_count) }));
}
