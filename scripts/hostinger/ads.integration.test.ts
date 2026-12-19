import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';
import { encryptCredentials } from '../../deploy/hostinger/mysql/social-credentials.mjs';
import { runAdsJobs } from '../../deploy/hostinger/mysql/ads.mjs';
import { syncExternalCampaigns } from '../../deploy/hostinger/mysql/ads-external.mjs';
import { adSource, campaignProblems, canEditCampaign, canRunCampaign, leadFromFields, microUnits, minorUnits } from '../../deploy/hostinger/mysql/ads-rules.mjs';
import { safeDetail } from '../../deploy/hostinger/mysql/ads-platforms.mjs';
import { PROPERTY_TYPES, BHK_OPTIONS, REQUIREMENTS, BUDGET_RANGES, HEARD_FROM_OPTIONS } from '../../src/lib/enquiry-options';
import { linkSocialHrms } from './social-hrms';

const socketPath = process.env['HOSTINGER_TEST_SOCKET'];
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.from('creative')]);
const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const tomorrow = new Date(Date.now() + 29.5 * 3600000).toISOString().slice(0, 10);
const place = { id: '1007765', name: 'Pune, Maharashtra, India', country: 'IN' };
const googleDraft = { provider: 'google', name: 'Kitchen search Pune', dailyBudget: 500, startDate: tomorrow, endDate: '', locations: [place], landingUrl: '', useEnquiryForm: true, headlines: ['Modular Kitchens Pune', 'Free Design Visit', 'Interior Home Expert'], descriptions: ['Factory-finish modular kitchens.', 'Book a free site visit today.'], keywords: ['modular kitchen pune'], keywordMatch: 'phrase', notPolitical: true };
const metaDraft = { provider: 'meta', name: 'Wardrobe leads', dailyBudget: 300, startDate: tomorrow, endDate: '', locations: [{ id: 'city:2295424', name: 'Pune, Maharashtra, India', country: 'IN' }], landingUrl: '', useEnquiryForm: false, objective: 'leads', specialCategory: 'none', pageId: 'page-1', leadFormId: 'form-1', leadFormName: 'Wardrobe form', ageMin: 25, ageMax: 55, gender: 'all', primaryText: 'Wardrobes made for your home.', headline: 'Free design visit', description: '', cta: 'GET_QUOTE', imageFileId: '' };

describe('ad campaign rules', () => {
  const approved = { manager: true, taskStatus: 'approved', campaignStatus: 'draft' };
  it('lets only the assigned employee prepare a campaign, while the task is in progress and nothing was launched', () => {
    expect(canEditCampaign({ employee: true, taskStatus: 'in_progress', campaignStatus: undefined })).toBe(true);
    expect(canEditCampaign({ employee: true, taskStatus: 'in_progress', campaignStatus: 'draft' })).toBe(true);
    expect(canEditCampaign({ employee: false, taskStatus: 'in_progress', campaignStatus: 'draft' })).toBe(false);
    expect(canEditCampaign({ employee: true, taskStatus: 'submitted', campaignStatus: 'draft' })).toBe(false);
    expect(canEditCampaign({ employee: true, taskStatus: 'in_progress', campaignStatus: 'active' })).toBe(false);
  });
  it('allows launch, pause and resume only for the reviewer and only after the task is approved', () => {
    expect(canRunCampaign('launch', approved)).toBe(true);
    expect(canRunCampaign('launch', { ...approved, manager: false })).toBe(false);
    for (const taskStatus of ['assigned', 'in_progress', 'submitted', 'under_review', 'head_review', 'revision_required']) expect(canRunCampaign('launch', { ...approved, taskStatus })).toBe(false);
    expect(canRunCampaign('launch', { ...approved, taskStatus: 'completed' })).toBe(true);
    expect(canRunCampaign('launch', { ...approved, campaignStatus: 'active' })).toBe(false);
    expect(canRunCampaign('launch', { ...approved, campaignStatus: 'failed' })).toBe(true);
    expect(canRunCampaign('launch', { ...approved, campaignStatus: 'launching' })).toBe(false);
    expect(canRunCampaign('launch', { ...approved, campaignStatus: 'launching', stale: true })).toBe(true);
    expect(canRunCampaign('pause', { ...approved, campaignStatus: 'active' })).toBe(true);
    expect(canRunCampaign('pause', { ...approved, campaignStatus: 'paused' })).toBe(false);
    expect(canRunCampaign('resume', { ...approved, campaignStatus: 'paused' })).toBe(true);
    expect(canRunCampaign('resume', { ...approved, campaignStatus: 'paused', manager: false })).toBe(false);
  });
  it('says what a campaign still needs before it can be submitted', () => {
    expect(campaignProblems(googleDraft, today)).toEqual([]);
    expect(campaignProblems({ ...metaDraft, imageFileId: randomUUID() }, today)).toEqual([]);
    expect(campaignProblems({ ...googleDraft, headlines: ['One', 'Two'], notPolitical: false, dailyBudget: 0 }, today)).toEqual(['Enter the daily budget.', 'Write at least 3 headlines.', 'Confirm that this is not political advertising.']);
    // The special ad category question has no default: an unanswered one blocks the campaign.
    expect(campaignProblems({ ...metaDraft, imageFileId: randomUUID(), specialCategory: '' }, today)).toEqual(['Answer the special ad category question.']);
    expect(campaignProblems({ ...googleDraft, startDate: '2020-01-01' }, today)).toEqual(['The start date has passed. Choose today or a later day.']);
    expect(campaignProblems({ ...googleDraft, useEnquiryForm: false, landingUrl: 'http://example.com' }, today)).toEqual(['Enter the https page the ad opens, or use the CRM enquiry form.']);
  });
  it('converts budgets to the units each platform takes', () => {
    expect(minorUnits(500, 'INR')).toBe(50000);
    expect(minorUnits(500, 'JPY')).toBe(500);
    expect(microUnits(499.99)).toBe(499990000);
  });
  it('reads a Meta lead form answer as a lead and names its campaign', () => {
    expect(leadFromFields([{ name: 'full_name', values: ['Asha Rao'] }, { name: 'phone_number', values: ['+919811122233'] }, { name: 'email', values: ['Asha@Example.com'] }, { name: 'city', values: ['Pune'] }, { name: 'budget', values: ['5 lakh'] }]))
      .toEqual({ name: 'Asha Rao', phone: '+919811122233', email: 'asha@example.com', city: 'Pune', notes: 'budget: 5 lakh' });
    expect(leadFromFields([{ name: 'first_name', values: ['Ravi'] }, { name: 'last_name', values: ['K'] }]).name).toBe('Ravi K');
    expect(adSource('meta', 'Wardrobe leads')).toBe('Meta Ads · Wardrobe leads');
    expect(adSource('google', 'Kitchen search')).toBe('Google Ads · Kitchen search');
  });
  it('never passes on anything that looks like a token in a platform reason', () => {
    expect(safeDetail(`Budget too low.\nToken ${'a'.repeat(60)}`)).toBe('Budget too low. Token …');
  });
});

type Reply = { status?: number; json?: unknown };
const soon = (hours: number) => new Date(Date.now() + hours * 3600000).toISOString();
const lead = (id: string, adId: string, name: string, phone: string) => ({ id, ad_id: adId, created_time: '2026-12-19T10:00:00+0000', field_data: [{ name: 'full_name', values: [name] }, { name: 'phone_number', values: [phone] }, { name: 'city', values: ['Pune'] }] });


const brief = (title: string, assigneeId: string, category = 'marketing') => ({ title, category, workType: 'ad_campaign', priority: 'medium', instructions: `Prepare ${title}`, target: 1, assigneeIds: [assigneeId], startAt: soon(1), deadline: soon(72) });
const round = (): Reply[] => [
  { json: { data: [{ date_start: today, impressions: '1200', clicks: '40', spend: '310.50', actions: [{ action_type: 'lead', value: '2' }] }] } },
  { json: { data: [lead('L1', 'ad-1', 'Asha Rao', '+919811122233'), lead('L2', 'some-other-ad', 'Other Ad', '+919811100000'), lead('L3', 'ad-1', 'Meera Again', '+919822200011')] } },
];

  /** What Google and then Meta answer when an account is read for campaigns made outside the CRM. */
const outside = (): Reply[] => [
    { json: { access_token: 'g-access-9' } },
    { json: { results: [{ campaign: { id: '77', name: 'Kitchen search Pune', status: 'ENABLED', advertisingChannelType: 'SEARCH' }, campaignBudget: { amountMicros: '500000000' } }, { campaign: { id: '901', name: 'Brand search', status: 'ENABLED', advertisingChannelType: 'SEARCH' }, campaignBudget: { amountMicros: '250000000' } }] } },
    { json: { results: [{ campaign: { id: '901' }, segments: { date: today }, metrics: { impressions: '800', clicks: '30', costMicros: '120000000', conversions: 1 } }, { campaign: { id: '77' }, segments: { date: today }, metrics: { impressions: '9', clicks: '1', costMicros: '1000000', conversions: 0 } }] } },
    { json: { results: [{ leadFormSubmissionData: { id: 'G-LEAD-1', campaign: 'customers/1112223333/campaigns/901', leadFormSubmissionFields: [{ fieldType: 'FULL_NAME', fieldValue: 'Kiran Shah' }, { fieldType: 'PHONE_NUMBER', fieldValue: '+919833300044' }] } }] } },
    { json: { data: [{ id: 'cmp-1', name: 'Wardrobe leads', effective_status: 'ACTIVE', objective: 'OUTCOME_LEADS' }, { id: 'cmp-out', name: 'Festive offer', effective_status: 'PAUSED', objective: 'OUTCOME_LEADS', daily_budget: '40000' }] } },
    { json: { data: [{ campaign_id: 'cmp-out', date_start: today, impressions: '500', clicks: '20', spend: '90.00', actions: [{ action_type: 'lead', value: '1' }] }, { campaign_id: 'cmp-1', date_start: today, impressions: '1', clicks: '1', spend: '1.00' }] } },
    { json: { data: [{ id: 'form-1', name: 'Enquiry form', status: 'ACTIVE' }] } },
    { json: { data: [{ ...lead('L1', 'ad-1', 'Asha Rao', '+919811122233'), campaign_id: 'cmp-1' }, { ...lead('L9', 'ad-out', 'Nisha Outside', '+919844400055'), campaign_id: 'cmp-out' }] } },
  ];

describe.skipIf(!socketPath)('Hostinger ad campaigns on isolated MySQL', () => {
  let pool: mysql.Pool, handler: (r: Request) => Promise<Response>;
  const origin = 'https://crm.example.invalid';
  const admin = randomUUID(), head = randomUUID(), manager = randomUUID(), editor = randomUUID(), designer = randomUUID(), sales = randomUUID();
  const social = randomUUID();
  const tokens = new Map<string, string>();
  const keyBefore = process.env['SOCIAL_CREDENTIALS_KEY'];
  let replies: Reply[] = [];
  let requests: { url: string; method: string; body: string }[] = [];
  const platformFetch = async (url: string | URL, init: RequestInit = {}) => {
    requests.push({ url: String(url), method: init.method ?? 'GET', body: init.body instanceof URLSearchParams ? init.body.toString() : typeof init.body === 'string' ? init.body : '' });
    const next = replies.shift();
    if (!next) throw new Error(`unexpected request ${String(url)}`);
    return new Response(JSON.stringify(next.json ?? {}), { status: next.status ?? 200 });
  };
  const expectUsed = () => expect(replies).toEqual([]);
  async function call(id: string, action: string, data?: unknown, headers: Record<string, string> = {}) {
    const res = await handler(new Request(`${origin}/api/hostinger/account`, { method: 'POST', headers: { origin, cookie: `__Host-crm_session=${tokens.get(id)}`, ...headers }, body: JSON.stringify(data === undefined ? { action } : { action, data }) }));
    return { status: res.status, body: await res.json() };
  }
  const send = (body: unknown) => handler(new Request(`${origin}/api/public/hostinger-enquiry`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) }));
  const change = (id: string, data: unknown) => call(id, 'social-change', data, { 'x-crm-upload': 'social' });
  const count = async (sql: string, values: unknown[] = []) => { const [rows] = await pool.query<mysql.RowDataPacket[]>(sql, values); return Number(rows[0]?.['n']); };
  const campaign = async (taskId: string) => { const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT status,external,last_error,last_error_detail,currency FROM hostinger_ads_campaigns WHERE task_id = ?', [taskId]); return rows[0]; };
  async function approve(taskId: string) {
    expect((await change(manager, { id: taskId, action: 'review' })).status).toBe(200);
    expect((await change(manager, { id: taskId, action: 'approve', quality: 4 })).status).toBe(200);
  }
  let googleTask = '', metaTask = '', imageId = '';

  beforeAll(async () => {
    process.env['SOCIAL_CREDENTIALS_KEY'] = 'ab'.repeat(32);
    pool = mysql.createPool({ socketPath, user: 'root', multipleStatements: true, timezone: 'Z' }); await pool.query('DROP DATABASE IF EXISTS ads_test; CREATE DATABASE ads_test'); await pool.end();
    pool = mysql.createPool({ socketPath, user: 'root', database: 'ads_test', multipleStatements: true, timezone: 'Z', dateStrings: true });
    for (const p of ['mysql-baseline.sql', 'hostinger-login-tables.sql', 'mysql/all-additive-tables.sql']) await pool.query(readFileSync(`deploy/hostinger/${p}`, 'utf8'));
    // Importing the file a second time changes nothing and reports no error.
    await pool.query(readFileSync('deploy/hostinger/mysql/all-additive-tables.sql', 'utf8'));
    await pool.execute("INSERT INTO departments (id,name,head_id) VALUES (?,'Social Media',?)", [social, head]);
    const people: [string, string, string | null, string | null, string][] = [
      [admin, 'super_admin', null, null, 'Director'], [head, 'team_head', social, null, 'Social Media Head'], [manager, 'team_member', social, head, 'Social Media Manager'],
      [editor, 'team_member', social, manager, 'Video Editor'], [designer, 'team_member', social, manager, 'Graphic Designer'], [sales, 'sales_executive', null, null, 'Sales Executive'],
    ];
    for (const [id, role, dept, mgr, designation] of people) {
      await pool.execute('INSERT INTO profiles (id,email,full_name,phone,is_active,joined_on,department_id,manager_id,designation) VALUES (?,?,?,?,1,?,?,?,?)', [id, `${id}@example.invalid`, designation, '+919800000001', '2026-01-01', dept, mgr, designation]);
      await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)', [randomUUID(), id, role]);
      await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?,?,UTC_TIMESTAMP(6))', [id, `${id}@example.invalid`]);
      const s = createSession(); tokens.set(id, s.token); await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)', [s.tokenHash, id, s.expiresAt]);
    }
    await linkSocialHrms(pool, social);
    handler = createAccountHandler({ pool, origin, consumeRateLimit: async () => true, socialFetch: platformFetch });
  });
  afterAll(async () => {
    if (keyBefore === undefined) delete process.env['SOCIAL_CREDENTIALS_KEY']; else process.env['SOCIAL_CREDENTIALS_KEY'] = keyBefore;
    if (pool) { await pool.query('DROP DATABASE ads_test'); await pool.end(); }
  });

  it('assigns an ad task only as Marketing work, to an employee who reports to the Manager', async () => {
    expect((await call(manager, 'social-create', brief('Google kitchen ads', editor, 'social_media'))).status).toBe(400);
    const made = await call(manager, 'social-create', brief('Google kitchen ads', editor));
    expect(made.status).toBe(201);
    googleTask = made.body.id;
    const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT t.category,ty.work_type FROM hostinger_social_tasks t JOIN hostinger_social_task_types ty ON ty.task_id=t.id WHERE t.id = ?', [googleTask]);
    expect(rows[0]).toMatchObject({ category: 'marketing', work_type: 'ad_campaign' });
    const list = await call(editor, 'ads-campaigns');
    expect(list.body.campaigns.map((c: { taskId: string; status: string }) => [c.taskId, c.status])).toEqual([[googleTask, 'not_prepared']]);
    // A colleague who is not on the task does not see it.
    expect((await call(designer, 'ads-campaigns')).body.campaigns).toEqual([]);
  });

  it('lets only the assigned employee prepare the campaign, and refuses to submit an unfinished one', async () => {
    expect((await call(editor, 'ads-save', { taskId: googleTask, draft: googleDraft })).status).toBe(409);
    expect((await change(editor, { id: googleTask, action: 'start' })).status).toBe(200);
    expect((await call(manager, 'ads-save', { taskId: googleTask, draft: googleDraft })).status).toBe(409);
    expect((await call(designer, 'ads-save', { taskId: googleTask, draft: googleDraft })).status).toBe(403);
    expect((await change(editor, { id: googleTask, action: 'submit' })).status).toBe(400);
    const unfinished = await call(editor, 'ads-save', { taskId: googleTask, draft: { ...googleDraft, headlines: ['Only one'] } });
    expect(unfinished.body).toEqual({ saved: true, problems: ['Write at least 3 headlines.'] });
    expect((await change(editor, { id: googleTask, action: 'submit' })).status).toBe(400);
    expect((await call(editor, 'ads-save', { taskId: googleTask, draft: googleDraft })).body.problems).toEqual([]);
    // An ad task hands in its campaign: no work file is needed.
    expect((await change(editor, { id: googleTask, action: 'submit' })).status).toBe(200);
    expect((await call(editor, 'ads-save', { taskId: googleTask, draft: googleDraft })).status).toBe(409);
    const seen = await call(manager, 'ads-campaign', { taskId: googleTask });
    expect(seen.body).toMatchObject({ adTask: true, canEdit: false, can: { launch: false, pause: false, resume: false }, problems: [] });
    expect(seen.body.campaign.link).toMatch(/^https:\/\/crm\.example\.invalid\/enquiry\?ad=[a-f0-9]{12}$/);
  });

  it('refuses a launch before approval, by the employee, and without a connected ad account', async () => {
    expect((await call(manager, 'ads-run', { taskId: googleTask, op: 'launch' })).status).toBe(409);
    await approve(googleTask);
    expect((await call(editor, 'ads-run', { taskId: googleTask, op: 'launch' })).status).toBe(409);
    const refused = await call(manager, 'ads-run', { taskId: googleTask, op: 'launch' });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toContain('not connected');
    expect(requests).toEqual([]);
    expect((await campaign(googleTask))?.['status']).toBe('draft');
  });

  it('connects the Google Ads account through the company Google app, for the Super Admin only', async () => {
    expect((await call(manager, 'ads-accounts')).status).toBe(403);
    expect((await call(admin, 'social-save-app', { provider: 'google', clientId: 'google-client', clientSecret: 'google-secret' })).status).toBe(200);
    expect((await call(admin, 'ads-connect-start', { provider: 'google' })).status).toBe(409);
    expect((await call(admin, 'ads-save-token', { developerToken: 'dev-token-123456' })).status).toBe(200);
    const started = await call(admin, 'ads-connect-start', { provider: 'google' });
    const url = new URL(started.body.url);
    expect(url.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/adwords');
    expect(url.searchParams.get('redirect_uri')).toBe(`${origin}/api/public/hostinger-social-oauth/google`);
    replies = [
      { json: { access_token: 'g-access', expires_in: 3600, refresh_token: 'g-refresh' } },
      { json: { resourceNames: ['customers/1112223333', 'customers/9998887777'] } },
      { json: { results: [{ customer: { id: '1112223333', descriptiveName: 'Interior Home Expert', currencyCode: 'INR', manager: false } }] } },
      { json: { results: [{ customer: { id: '9998887777', descriptiveName: 'Agency manager', currencyCode: 'INR', manager: true } }] } },
    ];
    requests = [];
    const back = await handler(new Request(`${origin}/api/public/hostinger-social-oauth/google?${new URLSearchParams({ state: url.searchParams.get('state') ?? '', code: 'one-time-code' })}`, { headers: { cookie: `__Host-crm_session=${tokens.get(admin)}` } }));
    expect(back.status).toBe(302);
    const location = new URL(back.headers.get('location') ?? '');
    expect([location.searchParams.get('connect'), location.searchParams.get('result')]).toEqual(['google_ads', 'choose']);
    expectUsed();
    expect(requests[1]?.url).toContain('/customers:listAccessibleCustomers');
    const options = await call(admin, 'ads-connect-options', { provider: 'google' });
    expect(options.body.options).toEqual([{ id: '1112223333', name: 'Interior Home Expert', detail: 'INR · ID 1112223333' }]);
    expect((await call(admin, 'ads-connect-choose', { provider: 'google', accountId: '9998887777' })).status).toBe(409);
    expect((await call(admin, 'ads-connect-choose', { provider: 'google', accountId: '1112223333' })).body).toEqual({ connected: true, accountName: 'Interior Home Expert' });
    const accounts = await call(admin, 'ads-accounts');
    expect(accounts.body.providers.find((p: { provider: string }) => p.provider === 'google').account).toMatchObject({ accountId: '1112223333', currency: 'INR', needsReconnect: false });
    const [stored] = await pool.query<mysql.RowDataPacket[]>('SELECT encrypted_credentials FROM hostinger_ads_accounts');
    expect(String(stored[0]?.['encrypted_credentials'])).not.toContain('g-refresh');
    expect(JSON.stringify(accounts.body)).not.toContain('dev-token');
  });

  it('launches the approved Google campaign paused-then-on, and lets the Manager pause and resume it', async () => {
    replies = [{ json: { access_token: 'g-access-2' } }, { json: { mutateOperationResponses: [{ campaignBudgetResult: { resourceName: 'customers/1112223333/campaignBudgets/5' } }, { campaignResult: { resourceName: 'customers/1112223333/campaigns/77' } }] } }, { json: { results: [{}] } }];
    requests = [];
    const launched = await call(manager, 'ads-run', { taskId: googleTask, op: 'launch' });
    expect(launched.body).toEqual({ ok: true, status: 'active' });
    expectUsed();
    const created = JSON.parse(requests[1]?.body ?? '{}');
    expect(requests[1]?.url).toContain('/customers/1112223333/googleAds:mutate');
    expect(created.mutateOperations[0].campaignBudgetOperation.create.amountMicros).toBe('500000000');
    expect(created.mutateOperations[1].campaignOperation.create).toMatchObject({ status: 'PAUSED', advertisingChannelType: 'SEARCH', name: 'Kitchen search Pune' });
    expect(created.mutateOperations.at(-1).adGroupAdOperation.create.ad.finalUrls[0]).toMatch(/\/enquiry\?ad=[a-f0-9]{12}$/);
    expect(JSON.parse(requests[2]?.body ?? '{}').operations[0].update).toEqual({ resourceName: 'customers/1112223333/campaigns/77', status: 'ENABLED' });
    expect(await campaign(googleTask)).toMatchObject({ status: 'active', currency: 'INR' });
    expect((await call(manager, 'ads-run', { taskId: googleTask, op: 'launch' })).status).toBe(409);
    expect((await call(editor, 'ads-run', { taskId: googleTask, op: 'pause' })).status).toBe(409);
    replies = [{ json: { access_token: 'g-access-3' } }, { json: { results: [{}] } }];
    expect((await call(manager, 'ads-run', { taskId: googleTask, op: 'pause' })).body).toEqual({ ok: true, status: 'paused' });
    expect(JSON.parse(requests.at(-1)?.body ?? '{}').operations[0].update.status).toBe('PAUSED');
    replies = [{ json: { access_token: 'g-access-4' } }, { json: { results: [{}] } }];
    expect((await call(head, 'ads-run', { taskId: googleTask, op: 'resume' })).body).toEqual({ ok: true, status: 'active' });
    const [events] = await pool.query<mysql.RowDataPacket[]>("SELECT action FROM hostinger_social_events WHERE task_id = ? AND action LIKE 'ad\\_%' ORDER BY created_at", [googleTask]);
    expect(events.map((e) => e['action'])).toEqual(['ad_campaign_prepared', 'ad_launched', 'ad_paused', 'ad_resumed']);
  });

  it('counts the ad task in the monthly Marketing targets like any other task', async () => {
    const month = new Date(new Date(soon(72)).getTime() + 5.5 * 3600000).toISOString().slice(0, 7);
    const report = await call(manager, 'social-monthly', { month, category: 'marketing', workType: 'ad_campaign' });
    expect(report.body.totals).toMatchObject({ total: 1, completed: 1 });
    expect(report.body.targets.work).toEqual({ assigned: 1, completed: 1, remaining: 0 });
  });

  it('marks an enquiry that came through the ad link with its campaign in Lead Desk', async () => {
    const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT id,code FROM hostinger_ads_campaigns WHERE task_id = ?', [googleTask]);
    const enquiry = { name: 'Meera Joshi', phone: '+919822200011', email: 'meera@example.com', property_type: PROPERTY_TYPES[0], bhk: BHK_OPTIONS[0], carpet_area: '900', requirement: REQUIREMENTS[0], budget_range: BUDGET_RANGES[0]?.label, pincode: '411001', address: '', city: 'Pune', state: 'Maharashtra', heard_from: HEARD_FROM_OPTIONS[0], message: '', company_website: '', layout: null, picture: null };
    expect((await send({ ...enquiry, ad: rows[0]?.["code"] })).status).toBe(201);
    expect((await send({ ...enquiry, name: 'Plain Visitor', phone: '+919822200022', email: 'plain@example.com', ad: "not-a-code" })).status).toBe(201);
    const [leads] = await pool.query<mysql.RowDataPacket[]>("SELECT l.name,l.source,l.assigned_to,a.campaign_id FROM leads l LEFT JOIN hostinger_ads_leads a ON a.lead_id=l.id WHERE l.email IN ('meera@example.com','plain@example.com') ORDER BY l.name");
    expect(leads.map((l) => [l['name'], l['source'], l['campaign_id']])).toEqual([['Meera Joshi', 'Google Ads · Kitchen search Pune', rows[0]?.['id']], ['Plain Visitor', HEARD_FROM_OPTIONS[0], null]]);
    expect(leads[0]?.['assigned_to']).toBe(sales);
  });

  it('shows why Meta refused a launch, and continues from where it stopped on the next try', async () => {
    metaTask = (await call(manager, 'social-create', brief('Meta wardrobe ads', designer))).body.id;
    expect((await change(designer, { id: metaTask, action: 'start' })).status).toBe(200);
    imageId = randomUUID();
    await pool.execute('INSERT INTO hostinger_social_files (id,task_id,name,mime,bytes) VALUES (?,?,?,?,?)', [imageId, metaTask, 'wardrobe.png', 'image/png', png]);
    expect((await call(designer, 'ads-save', { taskId: metaTask, draft: { ...metaDraft, imageFileId: randomUUID() } })).status).toBe(400);
    expect((await call(designer, 'ads-save', { taskId: metaTask, draft: { ...metaDraft, imageFileId: imageId } })).body.problems).toEqual([]);
    expect((await change(designer, { id: metaTask, action: 'submit' })).status).toBe(200);
    await approve(metaTask);
    await pool.execute("INSERT INTO hostinger_ads_accounts (provider,account_id,account_name,currency,encrypted_credentials,connected_by) VALUES ('meta','555','IHE Ads','INR',?,?)", [encryptCredentials({ userToken: 'm-user', clientId: 'app', clientSecret: 'secret', pages: [{ id: 'page-1', name: 'IHE Page', accessToken: 'm-page' }] }), admin]);
    replies = [{ json: { id: 'cmp-1' } }, { status: 400, json: { error: { code: 100, message: 'Invalid parameter', error_user_msg: 'Your budget is too low.' } } }];
    requests = [];
    const failed = await call(manager, 'ads-run', { taskId: metaTask, op: 'launch' });
    expect(failed.body).toEqual({ ok: false, reason: 'refused', detail: 'Your budget is too low.' });
    expect(new URLSearchParams(requests[0]?.body).get('status')).toBe('PAUSED');
    expect(new URLSearchParams(requests[0]?.body).get('special_ad_categories')).toBe('[]');
    expect(await campaign(metaTask)).toMatchObject({ status: 'failed', last_error: 'refused', last_error_detail: 'Your budget is too low.' });
    replies = [{ json: { id: 'set-1' } }, { json: { images: { 'wardrobe.png': { hash: 'hash-1' } } } }, { json: { id: 'cr-1' } }, { json: { id: 'ad-1' } }, { json: { success: true } }];
    requests = [];
    expect((await call(manager, 'ads-run', { taskId: metaTask, op: 'launch' })).body).toEqual({ ok: true, status: 'active' });
    expectUsed();
    // The campaign made on the first try is reused: the second try starts at the ad set.
    expect(requests.map((r) => r.url.split('/').at(-1))).toEqual(['adsets', 'adimages', 'adcreatives', 'ads', 'cmp-1']);
    const adSet = new URLSearchParams(requests[0]?.body);
    expect([adSet.get('campaign_id'), adSet.get('daily_budget'), adSet.get('optimization_goal')]).toEqual(['cmp-1', '30000', 'LEAD_GENERATION']);
    expect(new URLSearchParams(requests[1]?.body).get('bytes')).toBe(png.toString('base64'));
    expect(new URLSearchParams(requests[4]?.body).get('status')).toBe('ACTIVE');
    expect(JSON.parse(String((await campaign(metaTask))?.['external']))).toEqual({ campaignId: 'cmp-1', adSetId: 'set-1', imageHash: 'hash-1', creativeId: 'cr-1', adId: 'ad-1', accountId: '555' });
  });

  it('reads figures back and brings each Meta ad lead into Lead Desk once, marked with its campaign', async () => {
    await pool.execute("UPDATE hostinger_ads_campaigns SET status='paused', synced_at=UTC_TIMESTAMP(6) WHERE task_id = ?", [googleTask]);
    // The half-hourly read of outside campaigns is not due in this test; it has its own below.
    await pool.query("INSERT INTO hostinger_ads_account_sync (provider,account_id,synced_at) SELECT provider,account_id,UTC_TIMESTAMP(6) FROM hostinger_ads_accounts");
    replies = round();
    const first = await runAdsJobs(pool, { fetch: platformFetch });
    expect(first.campaigns).toEqual([expect.objectContaining({ ok: true, leads: 2 })]);
    await pool.execute('UPDATE hostinger_ads_campaigns SET synced_at = NULL WHERE task_id = ?', [metaTask]);
    replies = round();
    expect((await runAdsJobs(pool, { fetch: platformFetch })).campaigns).toEqual([expect.objectContaining({ ok: true, leads: 0 })]);
    const [leads] = await pool.query<mysql.RowDataPacket[]>("SELECT l.name,l.source,l.status,l.assigned_to FROM leads l JOIN hostinger_ads_leads a ON a.lead_id=l.id WHERE a.provider='meta' ORDER BY l.name");
    expect(leads.map((l) => [l['name'], l['source'], l['status']])).toEqual([['Asha Rao', 'Meta Ads · Wardrobe leads', 'follow_up'], ['Meera Again', 'Meta Ads · Wardrobe leads', 'follow_up']]);
    // A person who enquired before stays with the executive who already has them.
    expect(leads.every((l) => l['assigned_to'] === sales)).toBe(true);
    const desk = await call(sales, 'leads');
    expect(desk.body.leads.filter((l: { source: string | null }) => l.source === 'Meta Ads · Wardrobe leads')).toHaveLength(2);
  });

  it('shows ad figures in the Marketing report to Head and Manager only', async () => {
    expect((await call(designer, 'ads-report', {})).status).toBe(403);
    const report = await call(manager, 'ads-report', {});
    expect(report.body.trends).toContainEqual(expect.objectContaining({currency:'INR', spend:310.5}));
    expect(report.body.trends).toContainEqual(expect.objectContaining({leads:3}));
    expect(report.body.totals).toEqual(expect.arrayContaining([expect.objectContaining({ provider: 'meta', currency: 'INR', campaigns: 1, impressions: 1200, clicks: 40, spend: 310.5, leads: 2, conversions: 2, revenue: 0, dailyBudget: 300 }), expect.objectContaining({ provider: 'google', currency: 'INR', campaigns: 1, impressions: 0, clicks: 0, spend: 0, leads: 1, conversions: null })]));
    const list = await call(designer, 'ads-campaigns');
    expect(list.body.campaigns).toEqual([expect.objectContaining({ taskId: metaTask, status: 'active', spend: 310.5, leads: 2 })]);
  });

  it('counts revenue only from payments Finance confirmed for leads the campaign brought in', async () => {
    const [leads] = await pool.query<mysql.RowDataPacket[]>("SELECT a.lead_id FROM hostinger_ads_leads a WHERE a.provider='meta' LIMIT 1");
    const leadId = String(leads[0]?.['lead_id']);
    const snapshot=async()=> (await pool.query('SELECT * FROM leads WHERE id=?',[leadId]))[0];
    const beforeLabel=await snapshot();
    expect((await call(editor,'social-studio',{op:'label',id:leadId,rating:'Invalid'})).status).toBe(403);
    expect((await call(admin,'social-studio',{op:'label',id:leadId,rating:'Genuine'})).status).toBe(200);
    expect(await snapshot()).toEqual(beforeLabel);
    const [columns] = await pool.query<mysql.RowDataPacket[]>("SELECT COLUMN_NAME c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='ads_test' AND TABLE_NAME='payment_requests' AND IS_NULLABLE='NO' AND COLUMN_DEFAULT IS NULL");
    const base: Record<string, unknown> = { id: randomUUID(), lead_id: leadId, amount: 25000, customer_name: 'Asha Rao', method: 'upi', status: 'confirmed' };
    const add = async (over: Record<string, unknown>) => {
      const row: Record<string, unknown> = { ...base, ...over };
      for (const { c } of columns) if (!(String(c) in row)) row[String(c)] = 'x';
      const keys = Object.keys(row);
      await pool.query(`INSERT INTO payment_requests (${keys.map((k) => `\`${k}\``).join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map((k) => row[k]));
    };
    await add({ confirmed_at: new Date().toISOString().slice(0, 19).replace('T', ' ') });
    await add({ id: randomUUID(), amount: 9000, status: 'pending' });
    const report = await call(manager, 'ads-report', {});
    expect(report.body.totals.find((t: { provider: string }) => t.provider === 'meta')).toMatchObject({ revenue: 25000, spend: 310.5 });
  });

  it('raises a launched campaign budget only after a reviewer who did not ask approves it', async () => {
    const budget = async () => { const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT details FROM hostinger_ads_campaigns WHERE task_id = ?', [metaTask]); return JSON.parse(String(rows[0]?.['details'])).dailyBudget; };
    const [owner] = await pool.query<mysql.RowDataPacket[]>('SELECT assignee_id FROM hostinger_social_tasks WHERE id = ?', [metaTask]);
    const employee = String(owner[0]?.['assignee_id']), other = employee === designer ? editor : designer;
    expect((await call(other, 'ads-budget-request', { taskId: metaTask, dailyBudget: 900 })).status).toBe(403);
    expect((await call(employee, 'ads-budget-request', { taskId: metaTask, dailyBudget: 200 })).status).toBe(400);
    const asked = await call(employee, 'ads-budget-request', { taskId: metaTask, dailyBudget: 500, reason: 'Leads are cheap this week' });
    expect(asked.status).toBe(201);
    expect((await call(employee, 'ads-budget-request', { taskId: metaTask, dailyBudget: 600 })).status).toBe(409);
    // Nothing reaches Meta, and the saved budget stays, until someone else approves.
    expect(await budget()).toBe(300);
    expect((await call(employee, 'ads-budget-decide', { id: asked.body.id, approve: true })).status).toBe(409);
    expect((await call(manager, 'ads-campaign', { taskId: metaTask })).body).toMatchObject({ budgetRequest: { from: 300, to: 500 }, can: { decideBudget: true, requestBudget: false } });
    requests = []; replies = [{ json: { success: true } }];
    const decisions = await Promise.all([manager, head].map((reviewer) => call(reviewer, 'ads-budget-decide', { id: asked.body.id, approve: true })));
    expect(decisions.map((v) => v.status).toSorted((a, b) => a - b)).toEqual([200,409]);
    expect(decisions.find((v) => v.status === 200)?.body).toEqual({ ok: true, status: 'approved', dailyBudget: 500 });
    expectUsed();
    expect(requests[0]?.url).toContain('/set-1');
    expect(requests[0]?.body).toContain('daily_budget=50000');
    expect(await budget()).toBe(500);
    // A Manager's own request waits for the Head; a platform refusal leaves the budget and the request as they were.
    const own = await call(manager, 'ads-budget-request', { taskId: metaTask, dailyBudget: 800 });
    expect((await call(manager, 'ads-budget-decide', { id: own.body.id, approve: true })).status).toBe(409);
    replies = [{ status: 400, json: { error: { message: 'Budget is above the account spending limit.' } } }];
    expect((await call(head, 'ads-budget-decide', { id: own.body.id, approve: true })).body).toMatchObject({ ok: false, detail: 'Budget is above the account spending limit.' });
    expect(await budget()).toBe(500);
    replies = [{ json: { success: true } }];
    expect((await call(head, 'ads-budget-decide', { id: own.body.id, approve: true })).body).toMatchObject({ ok: true, dailyBudget: 800 });
    const [log] = await pool.query<mysql.RowDataPacket[]>("SELECT old_value,new_value FROM audit_logs WHERE entity_type='ad_campaign' ORDER BY created_at");
    expect(log.map((r) => [r['old_value'], r['new_value']])).toEqual([['300', '500'], ['500', '800']]);
  });

  it('brings in campaigns made outside the CRM with their figures and leads, once each, for the Head and Super Admin only', async () => {
    await pool.query('DELETE FROM hostinger_ads_account_sync');
    const counts = async () => [await count('SELECT COUNT(*) n FROM hostinger_ads_external_campaigns'), await count('SELECT COUNT(*) n FROM hostinger_ads_metrics m JOIN hostinger_ads_external_campaigns k ON k.id=m.campaign_id'), await count('SELECT COUNT(*) n FROM hostinger_ads_leads l JOIN hostinger_ads_external_campaigns k ON k.id=l.campaign_id'), await count('SELECT COUNT(*) n FROM leads')];
    const leadsBefore = await count('SELECT COUNT(*) n FROM leads');
    replies = outside(); requests = [];
    const first = await syncExternalCampaigns(pool, { fetch: platformFetch }, new Date(), { all: true });
    expectUsed();
    expect(first.accounts).toEqual([{ provider: 'google', accountId: '1112223333', ok: true, campaigns: 1, leads: 1 }, { provider: 'meta', accountId: '555', ok: true, campaigns: 1, leads: 1 }]);
    // Nothing is ever changed at the platform: every request only reads.
    expect(requests.every((r) => r.method === 'GET' || r.url.includes('googleAds:search') || r.url.includes('oauth2'))).toBe(true);
    // The campaigns the CRM launched (77 and cmp-1) are not listed a second time, and their figures are not stored twice.
    expect(await counts()).toEqual([2, 2, 2, leadsBefore + 2]);
    // Reading the same answers again adds nothing: no second campaign, day or lead.
    replies = outside();
    const again = await syncExternalCampaigns(pool, { fetch: platformFetch }, new Date(), { all: true });
    expect(again.accounts.map((a: { leads?: number }) => a.leads)).toEqual([0, 0]);
    expect(await counts()).toEqual([2, 2, 2, leadsBefore + 2]);
    // On the timer an account read within the last half hour is left alone.
    replies = [];
    expect((await syncExternalCampaigns(pool, { fetch: platformFetch })).accounts).toEqual([]);
    const [made] = await pool.query<mysql.RowDataPacket[]>("SELECT l.name,l.source FROM leads l JOIN hostinger_ads_leads a ON a.lead_id=l.id JOIN hostinger_ads_external_campaigns k ON k.id=a.campaign_id ORDER BY l.name");
    expect(made.map((l) => [l['name'], l['source']])).toEqual([['Kiran Shah', 'Google Ads · Brand search'], ['Nisha Outside', 'Meta Ads · Festive offer']]);
    // They belong to no task or reporting line: the Head and the Super Admin see them, a Manager does not.
    const seen = (await call(head, 'ads-campaigns')).body.external;
    expect(seen.map((k: { name: string; status: string; dailyBudget: number; spend: number; leads: number }) => [k.name, k.status, k.dailyBudget, k.spend, k.leads])).toEqual([['Brand search', 'active', 250, 120, 1], ['Festive offer', 'paused', 400, 90, 1]]);
    expect((await call(manager, 'ads-campaigns')).body.external).toEqual([]);
    const report = (await call(admin, 'ads-report', {})).body.campaigns.filter((c: { outside?: boolean }) => c.outside);
    expect(report.map((c: { name: string; spend: number; leads: number; conversions: number }) => [c.name, c.spend, c.leads, c.conversions])).toEqual([['Brand search', 120, 1, 1], ['Festive offer', 90, 1, 1]]);
    expect((await call(manager, 'ads-report', {})).body.campaigns.some((c: { outside?: boolean }) => c.outside)).toBe(false);
  });

  it('keeps a second authorised ad account beside the first and runs each campaign in its own account', async () => {
    const started = await call(admin, 'ads-connect-start', { provider: 'google' });
    replies = [
      { json: { access_token: 'g-access-b', expires_in: 3600, refresh_token: 'g-refresh-b' } },
      { json: { resourceNames: ['customers/4445556666'] } },
      { json: { results: [{ customer: { id: '4445556666', descriptiveName: 'IHE Showroom', currencyCode: 'INR', manager: false } }] } },
    ];
    await handler(new Request(`${origin}/api/public/hostinger-social-oauth/google?${new URLSearchParams({ state: new URL(started.body.url).searchParams.get('state') ?? '', code: 'second-code' })}`, { headers: { cookie: `__Host-crm_session=${tokens.get(admin)}` } }));
    expect((await call(admin, 'ads-connect-choose', { provider: 'google', accountId: '4445556666' })).body).toEqual({ connected: true, accountName: 'IHE Showroom' });
    const google = (await call(admin, 'ads-accounts')).body.providers.find((p: { provider: string }) => p.provider === 'google');
    expect(google.accounts.map((a: { accountId: string }) => a.accountId)).toEqual(['1112223333', '4445556666']);
    // The first account's row is untouched; the new one is stored beside it, sealed.
    expect(await count("SELECT COUNT(*) n FROM hostinger_ads_accounts WHERE provider='google' AND account_id='1112223333'")).toBe(1);
    const [more] = await pool.query<mysql.RowDataPacket[]>('SELECT account_id,encrypted_credentials FROM hostinger_ads_more_accounts');
    expect(more.map((r) => r['account_id'])).toEqual(['4445556666']);
    expect(String(more[0]?.['encrypted_credentials'])).not.toContain('g-refresh-b');
    expect((await call(manager, 'ads-campaign', { taskId: googleTask })).body.accounts.filter((a: { provider: string }) => a.provider === 'google')).toHaveLength(2);
    // The campaign launched from the first account is still paused there, not in the new one.
    await pool.execute("UPDATE hostinger_ads_campaigns SET status='active' WHERE task_id = ?", [googleTask]);
    replies = [{ json: { access_token: 'g-access-c' } }, { json: { results: [{}] } }]; requests = [];
    expect((await call(manager, 'ads-run', { taskId: googleTask, op: 'pause' })).body).toEqual({ ok: true, status: 'paused' });
    expect(requests[1]?.url).toContain('/customers/1112223333/');
    // Disconnecting one account leaves the other connected, and only the removed sign-in is withdrawn at Google.
    replies = [{ json: {} }]; requests = [];
    expect((await call(admin, 'ads-disconnect', { provider: 'google', accountId: '4445556666' })).body).toEqual({ disconnected: true, revoked: true });
    expect(requests[0]?.body).toContain('g-refresh-b');
    const left = (await call(admin, 'ads-accounts')).body.providers.find((p: { provider: string }) => p.provider === 'google');
    expect(left.accounts.map((a: { accountId: string }) => a.accountId)).toEqual(['1112223333']);
  });

  it('scopes business reporting and protects channel administration',async()=>{
    expect((await call(editor,'social-growth',{op:'overview'})).status).toBe(403);
    expect((await call(manager,'social-growth',{op:'channels'})).status).toBe(403);
    expect((await call(manager,'social-growth',{op:'overview'})).status).toBe(200);
    expect((await call(admin,'social-growth',{op:'overview'})).status).toBe(200);
    expect((await call(manager,'social-growth',{op:'template',title:'Client',caption:'Hello',tags:'Design'})).status).toBe(200);
    expect((await call(head,'social-growth',{op:'templates'})).body.items).toHaveLength(0);
  });
});
