/** Node-only: the requests sent to the Meta Marketing API and the Google Ads API. No database access here.
 * A failure is reduced to a short category plus the platform's own one-line reason (never a token), so the
 * Manager can see why a campaign was refused. */
import { GRAPH, META_VERSION, metaCategory, safeDetail } from './social-platforms.mjs';
import { microUnits, minorUnits } from './ads-rules.mjs';

const TIMEOUT_MS = 60000;
/** Google retires each version about a year after release; GOOGLE_ADS_API_VERSION on the hosting overrides this one. */
export const GOOGLE_ADS_VERSION = 'v26';
const googleBase = (env = process.env) => `https://googleads.googleapis.com/${/^v\d{1,3}$/.test(env.GOOGLE_ADS_API_VERSION ?? '') ? env.GOOGLE_ADS_API_VERSION : GOOGLE_ADS_VERSION}`;

/** category: auth | permission | rate-limit | refused | network. detail: the platform's reason in its own words, or ''. */
export class AdsError extends Error {
  constructor(category, detail = '') {
    super(`ads-platform-${category}`);
    this.category = category;
    this.detail = detail;
  }
}

/** One line, at most 300 characters, with anything that looks like a key or token blanked out. */
export { safeDetail };

function googleAdsCategory(status, body) {
  const state = body?.error?.status ?? '';
  if (status === 401 || state === 'UNAUTHENTICATED') return 'auth';
  if (status === 429 || state === 'RESOURCE_EXHAUSTED') return 'rate-limit';
  if (status === 403 || state === 'PERMISSION_DENIED') return 'permission';
  return 'refused';
}
const metaDetail = (body) => safeDetail(body?.error?.error_user_msg || body?.error?.message);
const googleDetail = (body) => safeDetail(body?.error?.details?.[0]?.errors?.[0]?.message || body?.error?.message);

async function call(f, url, init, provider) {
  let response;
  try { response = await f(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }); } catch { throw new AdsError('network'); }
  let body = null;
  try { body = await response.json(); } catch { /* A reply without JSON is judged by its status alone. */ }
  if (!response.ok) throw new AdsError(provider === 'meta' ? metaCategory(response.status, body) : googleAdsCategory(response.status, body), provider === 'meta' ? metaDetail(body) : googleDetail(body));
  if (!body || typeof body !== 'object') throw new AdsError('refused');
  return body;
}

/* ---------------- Meta ---------------- */

export const META_ADS_SCOPES = ['ads_management', 'ads_read', 'pages_show_list', 'pages_read_engagement', 'pages_manage_ads', 'leads_retrieval', 'business_management'];
export const metaAdsAuthUrl = ({ clientId, redirectUri, state }) => `https://www.facebook.com/${META_VERSION}/dialog/oauth?${new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: META_ADS_SCOPES.join(','), auth_type: 'rerequest', state })}`;

const metaGet = (f, path, token, query = {}) => call(f, `${GRAPH}/${path}?${new URLSearchParams({ ...query, access_token: token })}`, { method: 'GET' }, 'meta');
/** Nested values travel as JSON text, the way the Marketing API expects them in a form post. */
export const metaPost = (f, path, token, fields) => call(f, `${GRAPH}/${path}`, { method: 'POST', body: new URLSearchParams({ ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])), access_token: token }) }, 'meta');
const idOf = (body) => { if (typeof body.id !== 'string' || !body.id) throw new AdsError('refused'); return body.id; };

/** The ad accounts the signed-in person may advertise from. */
export async function metaAdAccounts(f, token) {
  const body = await metaGet(f, 'me/adaccounts', token, { fields: 'account_id,name,currency,account_status', limit: '100' });
  return (Array.isArray(body.data) ? body.data : []).filter((a) => typeof a?.account_id === 'string').map((a) => ({ id: a.account_id, name: String(a.name ?? a.account_id).slice(0, 200), currency: String(a.currency ?? '').slice(0, 10), active: Number(a.account_status) === 1 }));
}

/** The lead forms of a Page that can still take answers. */
export async function metaLeadForms(f, pageId, pageToken) {
  const body = await metaGet(f, `${encodeURIComponent(pageId)}/leadgen_forms`, pageToken, { fields: 'id,name,status', limit: '100' });
  return (Array.isArray(body.data) ? body.data : []).filter((form) => typeof form?.id === 'string' && form.status !== 'ARCHIVED').map((form) => ({ id: form.id, name: String(form.name ?? form.id).slice(0, 200) }));
}

/** Cities, regions and countries matching what was typed. */
export async function metaLocations(f, token, q) {
  const body = await metaGet(f, 'search', token, { type: 'adgeolocation', location_types: JSON.stringify(['city', 'region', 'country']), q, limit: '12' });
  return (Array.isArray(body.data) ? body.data : []).filter((l) => typeof l?.key === 'string' && ['city', 'region', 'country'].includes(l.type)).map((l) => ({ id: `${l.type}:${l.key}`, name: [l.name, l.type === 'city' ? l.region : null, l.type === 'country' ? null : l.country_name].filter(Boolean).join(', ').slice(0, 200), country: String(l.country_code ?? (l.type === 'country' ? l.key : '')).slice(0, 2).toUpperCase() }));
}

const META_CATEGORY_VALUES = { none: [], housing: ['HOUSING'], employment: ['EMPLOYMENT'], credit: ['FINANCIAL_PRODUCTS_SERVICES'], social_issues: ['ISSUES_ELECTIONS_POLITICS'] };
/** What Meta is sent for the chosen locations: { countries, regions, cities }. */
export function metaGeo(locations) {
  const geo = {};
  for (const l of locations) {
    const [type, key] = String(l.id).split(':');
    if (type === 'country') (geo.countries ??= []).push(key);
    else if (type === 'region') (geo.regions ??= []).push({ key });
    else if (type === 'city') (geo.cities ??= []).push({ key });
  }
  return geo;
}

/** Creates the campaign at Meta one object at a time and reports each new ID through `keep`, so a launch that stops
 * half-way continues from where it was. The campaign itself stays paused: nothing is spent until `metaSetStatus` activates it. */
export async function metaCreateCampaign(f, { token, accountId, currency }, d, have, keep, readImage) {
  const account = `act_${accountId}`;
  const ids = { ...have };
  const step = async (key, make) => { if (!ids[key]) { ids[key] = await make(); await keep({ ...ids }); } return ids[key]; };
  const special = META_CATEGORY_VALUES[d.specialCategory] ?? [];
  const countries = [...new Set(d.locations.map((l) => l.country).filter(Boolean))];
  const leads = d.objective === 'leads';
  await step('campaignId', async () => idOf(await metaPost(f, `${account}/campaigns`, token, { name: d.name, objective: leads ? 'OUTCOME_LEADS' : 'OUTCOME_TRAFFIC', status: 'PAUSED', special_ad_categories: special, ...(special.length && countries.length ? { special_ad_category_country: countries } : {}) })));
  // Housing, job and credit ads may not narrow by age or gender; Meta refuses them otherwise.
  const open = special.length > 0 && d.specialCategory !== 'social_issues';
  const targeting = { geo_locations: metaGeo(d.locations), age_min: open ? 18 : d.ageMin, age_max: open ? 65 : d.ageMax, ...(!open && d.gender !== 'all' ? { genders: [d.gender === 'male' ? 1 : 2] } : {}), targeting_automation: { advantage_audience: 0 } };
  const x=d.advanced??{};
  if(x.interests) targeting.flexible_spec=[{interests:refs(x.interests)}];
  if(x.audiences) targeting.custom_audiences=refs(x.audiences);
  if(x.exclude) targeting.excluded_custom_audiences=refs(x.exclude);
  if(x.placement==='facebook'||x.placement==='instagram')targeting.publisher_platforms=[x.placement];
  if(['reels','stories'].includes(x.placement)){
    targeting.publisher_platforms=['instagram'];targeting.instagram_positions=[x.placement==='stories'?'story':'reels'];
  }
  const total=minorUnits(d.dailyBudget,currency);
  const second=x.secondAudience?Math.floor(total*(x.secondPercent??50)/100):0;
  if(x.secondAudience&&(!second||!x.audiences||!x.variant||open||special.length))throw new AdsError('refused');
  for(const isB of second?[false,true]:[false]){
  const selected=second?{...targeting,custom_audiences:refs(isB?x.secondAudience:x.audiences),excluded_custom_audiences:refs([x.exclude,isB?x.audiences:x.secondAudience].filter(Boolean).join(','))}:targeting;
  await step(isB?'secondSetId':'adSetId', async () => idOf(await metaPost(f, `${account}/adsets`, token, {
    name: `${d.name} · ad set${second?(isB?" B":" A"):""}`, campaign_id: ids.campaignId, daily_budget: String(isB?second:total-second), billing_event: 'IMPRESSIONS',
    optimization_goal: leads ? 'LEAD_GENERATION' : 'LINK_CLICKS', bid_strategy: 'LOWEST_COST_WITHOUT_CAP', targeting:selected, status: 'ACTIVE',
    start_time: `${d.startDate}T00:00:00+0530`, ...(d.endDate ? { end_time: `${d.endDate}T23:59:59+0530` } : {}),
    ...(leads ? { promoted_object: { page_id: d.pageId }, destination_type: 'ON_AD' } : {}),
  })));
  }
  if(second)ids.secondMinor=second;
  if(!x.post) await step('imageHash', async () => {
    const body = await metaPost(f, `${account}/adimages`, token, { bytes: await readImage() });
    const image = Object.values(body.images ?? {})[0];
    if (typeof image?.hash !== 'string') throw new AdsError('refused');
    return image.hash;
  });
  const link=x.contact==='whatsapp'?`https://wa.me/${x.phone}`:d.link||'https://fb.me/';
  const cta=x.contact==='call'?{type:'CALL_NOW',value:{link:'tel:+'+x.phone}}:{type:d.cta,value:leads?{lead_gen_form_id:d.leadFormId}:{link}};
  const hashes=[ids.imageHash];
  for (const [i,id] of (x.cards??[]).entries()) hashes.push(await step('card'+i,async()=>{
    const result=await metaPost(f,`${account}/adimages`,token,{bytes:await readImage(id)});
    const hash=Object.values(result.images??{})[0]?.hash;
    if(!hash) throw new AdsError('refused');
    return hash;
  }));
  for(const [key,adKey,text] of [['creativeId','adId',d.primaryText],...(x.variant?[['variantCreative','variantId',x.variant]]:[])]){
    const data=x.video?{video_data:{video_id:x.video,image_hash:ids.imageHash,title:d.headline,message:text,call_to_action:cta}}:
      {link_data:{message:text,link,name:d.headline,...(d.description?{description:d.description}:{}),call_to_action:cta,...(hashes.length>1?{child_attachments:hashes.map(image_hash=>({image_hash,link,name:d.headline}))}:{image_hash:ids.imageHash})}};
    await step(key,async()=>idOf(await metaPost(f,`${account}/adcreatives`,token,{name:`${d.name} · creative`,...(x.post?{object_story_id:x.post}:{object_story_spec:{page_id:d.pageId,...data}})})));
    await step(adKey,async()=>idOf(await metaPost(f,`${account}/ads`,token,{name:`${d.name} · ${adKey==='adId'?'ad':'variant'}`,adset_id:second&&adKey==="variantId"?ids.secondSetId:ids.adSetId,creative:{creative_id:ids[key]},status:'ACTIVE'})));
  }
  return ids;
}

export async function metaSetStatus(f, token, campaignId, active) {
  await metaPost(f, encodeURIComponent(campaignId), token, { status: active ? 'ACTIVE' : 'PAUSED' });
}

const whole = (value) => { const n = Number(value); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
const money = (value) => { const n = Number(value); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0; };

/** Day-by-day figures of one campaign for the last 30 days: [{ day, impressions, clicks, spend, results }]. */
export async function metaInsights(f, token, campaignId) {
  const body = await metaGet(f, `${encodeURIComponent(campaignId)}/insights`, token, { fields: 'impressions,clicks,spend,actions', time_increment: '1', date_preset: 'last_30d', limit: '100' });
  return (Array.isArray(body.data) ? body.data : []).filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row?.date_start ?? '')).map((row) => ({
    day: row.date_start, impressions: whole(row.impressions), clicks: whole(row.clicks), spend: money(row.spend),
    results: whole((Array.isArray(row.actions) ? row.actions : []).find((a) => a?.action_type === 'lead')?.value),
  }));
}

/** The newest answers to a lead form: [{ id, adId, campaignId, createdAt, fields }]. */
export async function metaFormLeads(f, pageToken, formId) {
  const body = await metaGet(f, `${encodeURIComponent(formId)}/leads`, pageToken, { fields: 'id,created_time,ad_id,campaign_id,field_data', limit: '100' });
  return (Array.isArray(body.data) ? body.data : []).filter((lead) => typeof lead?.id === 'string').map((lead) => ({ id: lead.id, adId: typeof lead.ad_id === 'string' ? lead.ad_id : '', campaignId: typeof lead.campaign_id === 'string' ? lead.campaign_id : '', createdAt: typeof lead.created_time === 'string' ? lead.created_time : null, fields: lead.field_data }));
}

const STATES = { ACTIVE: 'active', ENABLED: 'active', PAUSED: 'paused' };
/** How a campaign made at the platform reads here: running, paused, or ended (archived, finished, removed or refused). */
const stateOf = (value) => STATES[String(value ?? '').toUpperCase()] ?? 'ended';
const dayRow = (row) => ({ day: row.date_start, impressions: whole(row.impressions), clicks: whole(row.clicks), spend: money(row.spend), results: whole((Array.isArray(row.actions) ? row.actions : []).find((a) => a?.action_type === 'lead')?.value) });
/** Follows Meta's "next page" marker for at most ten pages, so a large account is read in full without running on forever. */
async function metaAll(f, path, token, query) {
  const rows = [];
  let after = '';
  for (let page = 0; page < 10; page += 1) {
    const body = await metaGet(f, path, token, { ...query, ...(after ? { after } : {}) });
    rows.push(...(Array.isArray(body.data) ? body.data : []));
    after = body.paging?.next && typeof body.paging?.cursors?.after === 'string' ? body.paging.cursors.after : '';
    if (!after) break;
  }
  return rows;
}
/** Every campaign of a Meta ad account, whoever created it: [{ id, name, status, kind, dailyBudget }]. */
export async function metaAccountCampaigns(f, token, accountId, currency) {
  const rows = await metaAll(f, `act_${accountId}/campaigns`, token, { fields: 'id,name,effective_status,objective,daily_budget', limit: '200' });
  const unit = minorUnits(1, currency);
  return rows.filter((k) => typeof k?.id === 'string').map((k) => ({ id: k.id, name: String(k.name ?? k.id).slice(0, 300), status: stateOf(k.effective_status), kind: String(k.objective ?? '').slice(0, 60), dailyBudget: Number(k.daily_budget) > 0 ? Number(k.daily_budget) / unit : null }));
}
/** Day-by-day figures of every campaign of a Meta ad account for the last 30 days: [{ campaignId, day, ... }]. */
export async function metaAccountInsights(f, token, accountId) {
  const rows = await metaAll(f, `act_${accountId}/insights`, token, { level: 'campaign', fields: 'campaign_id,impressions,clicks,spend,actions', time_increment: '1', date_preset: 'last_30d', limit: '500' });
  return rows.filter((row) => typeof row?.campaign_id === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row?.date_start ?? '')).map((row) => ({ campaignId: row.campaign_id, ...dayRow(row) }));
}

/* ---------------- Google Ads ---------------- */

export const GOOGLE_ADS_SCOPE = 'https://www.googleapis.com/auth/adwords';
export const googleAdsAuthUrl = ({ clientId, redirectUri, state }) => `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: GOOGLE_ADS_SCOPE, access_type: 'offline', prompt: 'consent select_account', include_granted_scopes: 'false', state })}`;

const googleHeaders = (auth) => ({ authorization: `Bearer ${auth.accessToken}`, 'developer-token': auth.developerToken, 'content-type': 'application/json' });
const googlePost = (f, auth, path, body, env) => call(f, `${googleBase(env)}/${path}`, { method: 'POST', headers: googleHeaders(auth), body: JSON.stringify(body) }, 'google');
const digits = (value) => String(value ?? '').replace(/\D/g, '');

/** The Google Ads accounts the signed-in person can open directly. Manager accounts cannot run campaigns and are left out. */
export async function googleAdsCustomers(f, auth, env) {
  const listed = await call(f, `${googleBase(env)}/customers:listAccessibleCustomers`, { method: 'GET', headers: googleHeaders(auth) }, 'google');
  const ids = (Array.isArray(listed.resourceNames) ? listed.resourceNames : []).map((name) => digits(String(name).split('/')[1])).filter(Boolean).slice(0, 20);
  const found = [];
  for (const id of ids) {
    try {
      const body = await googlePost(f, auth, `customers/${id}/googleAds:search`, { query: 'SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.manager FROM customer LIMIT 1' }, env);
      const customer = body.results?.[0]?.customer;
      if (customer && customer.manager !== true) found.push({ id, name: String(customer.descriptiveName ?? id).slice(0, 200), currency: String(customer.currencyCode ?? '').slice(0, 10), active: true });
    } catch (error) {
      // An account that is closed or not yet set up is simply not offered; a sign-in or token problem stops the list.
      if (!(error instanceof AdsError) || error.category !== 'refused') throw error;
    }
  }
  return found;
}

export async function googleLocations(f, auth, q, env) {
  const body = await googlePost(f, auth, 'geoTargetConstants:suggest', { locale: 'en', locationNames: { names: [q] } }, env);
  return (Array.isArray(body.geoTargetConstantSuggestions) ? body.geoTargetConstantSuggestions : []).map((s) => s?.geoTargetConstant).filter((g) => typeof g?.resourceName === 'string' && g.status !== 'REMOVAL_PLANNED').slice(0, 12).map((g) => ({ id: digits(g.resourceName.split('/')[1]), name: String(g.canonicalName ?? g.name ?? '').slice(0, 200), country: String(g.countryCode ?? '').slice(0, 2).toUpperCase() }));
}

const MATCH = { broad: 'BROAD', phrase: 'PHRASE', exact: 'EXACT' };
/** A Search campaign with its budget, locations, one ad group, keywords and one responsive search ad, saved in a single
 * all-or-nothing request. The campaign is created paused; `googleSetStatus` switches it on. Returns its resource name. */
export async function googleCreateSearchCampaign(f, auth, customerId, d, env) {
  const base = `customers/${customerId}`;
  const budget = `${base}/campaignBudgets/-1`, campaign = `${base}/campaigns/-2`, group = `${base}/adGroups/-3`;
  const operations = [
    { campaignBudgetOperation: { create: { resourceName: budget, name: `${d.name} budget ${d.stamp}`, amountMicros: String(microUnits(d.dailyBudget)), deliveryMethod: 'STANDARD', explicitlyShared: false } } },
    { campaignOperation: { create: {
      resourceName: campaign, name: d.name, status: 'PAUSED', advertisingChannelType: 'SEARCH', campaignBudget: budget, targetSpend: {},
      networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false, targetPartnerSearchNetwork: false },
      geoTargetTypeSetting: { positiveGeoTargetType: 'PRESENCE' }, containsEuPoliticalAdvertising: 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING',
      startDateTime: `${d.startDate} 00:00:00`, ...(d.endDate ? { endDateTime: `${d.endDate} 23:59:59` } : {}),
    } } },
    ...d.locations.map((l) => ({ campaignCriterionOperation: { create: { campaign, location: { geoTargetConstant: `geoTargetConstants/${digits(l.id)}` } } } })),
    { adGroupOperation: { create: { resourceName: group, name: `${d.name} · ad group`, campaign, status: 'ENABLED', type: 'SEARCH_STANDARD' } } },
    ...d.keywords.map((text) => ({ adGroupCriterionOperation: { create: { adGroup: group, status: 'ENABLED', keyword: { text, matchType: MATCH[d.keywordMatch] ?? 'PHRASE' } } } })),
    { adGroupAdOperation: { create: { adGroup: group, status: 'ENABLED', ad: { finalUrls: [d.link], responsiveSearchAd: { headlines: d.headlines.map((text) => ({ text })), descriptions: d.descriptions.map((text) => ({ text })) } } } } },
  ];
  const x=d.advanced??{}, config=operations[1].campaignOperation.create;
  if(x.bid||x.channel){
    delete config.targetSpend;
    if(x.bid==='value')config.maximizeConversionValue={};else config.maximizeConversions={};
  }
  if(x.channel){
    delete config.networkSettings;
    config.advertisingChannelType=x.channel==='display'?'DISPLAY':'PERFORMANCE_MAX';
    operations.splice(operations.findIndex(op=>op.adGroupOperation));
    const asset=id=>`${base}/assets/${id}`;
    if(x.channel==='display'){
      operations.push({adGroupOperation:{create:{resourceName:group,name:d.name,campaign,status:'ENABLED',type:'DISPLAY_STANDARD'}}},
        {adGroupAdOperation:{create:{adGroup:group,status:'ENABLED',ad:{finalUrls:[d.link],responsiveDisplayAd:{businessName:x.business,longHeadline:{text:x.longTitle},headlines:d.headlines.slice(0,5).map(text=>({text})),descriptions:d.descriptions.slice(0,5).map(text=>({text})),marketingImages:[{asset:asset(x.landscape)}],squareMarketingImages:[{asset:asset(x.square)}],squareLogoImages:[{asset:asset(x.logo)}]}}}}});
    }else{
      config.brandGuidelinesEnabled=false;
      const assetGroup=base+'/assetGroups/-3';
      const texts=[...d.headlines.map(t=>['HEADLINE',t]),...d.descriptions.map(t=>['DESCRIPTION',t]),['LONG_HEADLINE',x.longTitle],['BUSINESS_NAME',x.business]];
      const links=[['MARKETING_IMAGE',asset(x.landscape)],['SQUARE_MARKETING_IMAGE',asset(x.square)],['LOGO',asset(x.logo)]];
      for(const [field,text] of texts){
        const resourceName=asset(-4-links.length);
        operations.push({assetOperation:{create:{resourceName,textAsset:{text}}}});
        links.push([field,resourceName]);
      }
      operations.push({assetGroupOperation:{create:{resourceName:assetGroup,name:d.name,campaign,finalUrls:[d.link],status:'ENABLED'}}});
      for(const [fieldType,assetName] of links)operations.push({assetGroupAssetOperation:{create:{fieldType,assetGroup,asset:assetName}}});
    }
  }
  for(const text of new Set((x.negative??'').split(',').map(t=>t.trim()).filter(Boolean)))operations.push({campaignCriterionOperation:{create:{campaign,negative:true,keyword:{text,matchType:'PHRASE'}}}});
  if(x.audiences) for(const id of x.audiences.split(','))operations.push({adGroupCriterionOperation:{create:{adGroup:group,status:'ENABLED',userList:{userList:base+'/userLists/'+id}}}});
  const body = await googlePost(f, auth, `${base}/googleAds:mutate`, { mutateOperations: operations }, env);
  const created = (Array.isArray(body.mutateOperationResponses) ? body.mutateOperationResponses : []).map((r) => r?.campaignResult?.resourceName).find((name) => typeof name === 'string');
  if (!created) throw new AdsError('refused');
  return created;
}

export async function googleSetStatus(f, auth, customerId, resourceName, active, env) {
  await googlePost(f, auth, `customers/${customerId}/campaigns:mutate`, { operations: [{ update: { resourceName, status: active ? 'ENABLED' : 'PAUSED' }, updateMask: 'status' }] }, env);
}

/** Day-by-day figures of one campaign for the last 30 days, in the same shape as Meta's. */
export async function googleMetrics(f, auth, customerId, resourceName, env) {
  const id = digits(String(resourceName).split('/').at(-1));
  const body = await googlePost(f, auth, `customers/${customerId}/googleAds:search`, { query: `SELECT segments.date, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions FROM campaign WHERE campaign.id = ${id} AND segments.date DURING LAST_30_DAYS` }, env);
  return (Array.isArray(body.results) ? body.results : []).filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row?.segments?.date ?? '')).map((row) => ({
    day: row.segments.date, impressions: whole(row.metrics?.impressions), clicks: whole(row.metrics?.clicks), spend: money(Number(row.metrics?.costMicros ?? 0) / 1e6), results: whole(row.metrics?.conversions),
  }));
}

/** Raises or lowers the daily budget of a launched Meta campaign (set on its ad set). */
export async function metaSetBudget(f, token, adSetId, amount, currency, reserved=0) {
  await metaPost(f, encodeURIComponent(adSetId), token, { daily_budget: String(minorUnits(amount, currency)-reserved) });
}
/** Sets the daily budget of a launched Google campaign: the campaign names its budget, and that budget is changed. */
export async function googleSetBudget(f, auth, customerId, resourceName, amount, env) {
  const id = digits(String(resourceName).split('/').at(-1));
  const body = await googlePost(f, auth, `customers/${customerId}/googleAds:search`, { query: `SELECT campaign.campaign_budget FROM campaign WHERE campaign.id = ${id}` }, env);
  const budget = (Array.isArray(body.results) ? body.results : [])[0]?.campaign?.campaignBudget;
  if (typeof budget !== 'string' || !budget) throw new AdsError('refused');
  await googlePost(f, auth, `customers/${customerId}/campaignBudgets:mutate`, { operations: [{ update: { resourceName: budget, amountMicros: String(microUnits(amount)) }, updateMask: 'amount_micros' }] }, env);
}

/** Every campaign of a Google Ads account that is not removed, whoever created it: [{ id, name, status, kind, dailyBudget }]. */
export async function googleAccountCampaigns(f, auth, customerId, env) {
  const body = await googlePost(f, auth, `customers/${customerId}/googleAds:search`, { query: "SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, campaign_budget.amount_micros FROM campaign WHERE campaign.status != 'REMOVED'" }, env);
  return (Array.isArray(body.results) ? body.results : []).filter((row) => digits(row?.campaign?.id)).map((row) => ({ id: digits(row.campaign.id), name: String(row.campaign.name ?? row.campaign.id).slice(0, 300), status: stateOf(row.campaign.status), kind: String(row.campaign.advertisingChannelType ?? '').slice(0, 60), dailyBudget: Number(row.campaignBudget?.amountMicros) > 0 ? money(Number(row.campaignBudget.amountMicros) / 1e6) : null }));
}
/** Day-by-day figures of every campaign of a Google Ads account for the last 30 days: [{ campaignId, day, ... }]. */
export async function googleAccountMetrics(f, auth, customerId, env) {
  const body = await googlePost(f, auth, `customers/${customerId}/googleAds:search`, { query: 'SELECT campaign.id, segments.date, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions FROM campaign WHERE segments.date DURING LAST_30_DAYS' }, env);
  return (Array.isArray(body.results) ? body.results : []).filter((row) => digits(row?.campaign?.id) && /^\d{4}-\d{2}-\d{2}$/.test(row?.segments?.date ?? '')).map((row) => ({
    campaignId: digits(row.campaign.id), day: row.segments.date, impressions: whole(row.metrics?.impressions), clicks: whole(row.metrics?.clicks), spend: money(Number(row.metrics?.costMicros ?? 0) / 1e6), results: whole(row.metrics?.conversions),
  }));
}
/** Answers to Google lead forms (Google keeps them 60 days), in the shape of a Meta form answer: [{ id, campaignId, fields }]. */
export async function googleLeadSubmissions(f, auth, customerId, env) {
  const body = await googlePost(f, auth, `customers/${customerId}/googleAds:search`, { query: 'SELECT lead_form_submission_data.id, lead_form_submission_data.campaign, lead_form_submission_data.lead_form_submission_fields FROM lead_form_submission_data' }, env);
  return (Array.isArray(body.results) ? body.results : []).map((row) => row?.leadFormSubmissionData).filter((lead) => typeof lead?.id === 'string' && lead.id).map((lead) => ({
    id: lead.id.slice(0, 100), campaignId: digits(String(lead.campaign ?? '').split('/').at(-1)),
    fields: (Array.isArray(lead.leadFormSubmissionFields) ? lead.leadFormSubmissionFields : []).map((field) => ({ name: String(field?.fieldType ?? '').toLowerCase(), values: [String(field?.fieldValue ?? '')] })),
  }));
}

export async function adChoices(f,account,d){
 if(d.provider==='meta'){
  const page=account.pages.find(p=>p.id===d.pageId);
  if(d.source==='posts'&&!page) throw new AdsError('permission','Select a Page first');
  const base='act_'+account.accountId+'/';
  const req={
   interests:['search',{type:'adinterest',q:d.q,limit:'30'}],
   audiences:[base+'customaudiences',{fields:'id,name,subtype',limit:'100'}],
   videos:[base+'advideos',{fields:'id,title',limit:'100'}],
   posts:[page?.id+'/published_posts',{fields:'id,message,created_time',limit:'100'}]
  }[d.source];
  if(!req)throw new AdsError('refused');
  const data=await metaGet(f,req[0],d.source==='posts'?page.accessToken:account.token,req[1]);
  return list(data.data??[],r=>r.id,r=>r.name||r.title||r.message||r.created_time);
 }
 const search=query=>googlePost(f,account.auth,'customers/'+account.accountId+'/googleAds:search',{query});
 if(d.source==='audiences'){
  const data=await search("SELECT user_list.id,user_list.name FROM user_list WHERE user_list.membership_status = 'OPEN' LIMIT 100");
  return list(data.results??[],r=>r.userList.id,r=>r.userList.name);
 }
 if(d.source!=='images')throw new AdsError('refused');
 const data=await search("SELECT asset.id,asset.name,asset.image_asset.full_size.width_pixels,asset.image_asset.full_size.height_pixels FROM asset WHERE asset.type = 'IMAGE' LIMIT 100");
 return list(data.results??[],r=>r.asset.id,r=>(r.asset.name||r.asset.id)+' · '+r.asset.imageAsset.fullSize.widthPixels+' × '+r.asset.imageAsset.fullSize.heightPixels);
}
export async function searchTerms(f,account,resource){
 const id=digits(resource.split('/').at(-1));
 if(!id)throw new AdsError('refused');
 const rows=await googlePost(f,account.auth,'customers/'+account.accountId+'/googleAds:search',{query:'SELECT search_term_view.search_term, metrics.clicks, metrics.impressions, metrics.conversions FROM search_term_view WHERE campaign.id = '+id+' AND segments.date DURING LAST_30_DAYS ORDER BY metrics.clicks DESC LIMIT 100'});
 return (rows.results??[]).map(r=>({term:String(r.searchTermView.searchTerm),clicks:Number(r.metrics.clicks),views:Number(r.metrics.impressions),conversions:Number(r.metrics.conversions)}));
}

  const refs=s=>s.split(',').map(id=>({id}));

 const list=(rows,id,name)=>rows.slice(0,100).map(r=>({id:String(id(r)??''),name:String(name(r)||id(r)).slice(0,160)})).filter(i=>i.id);
