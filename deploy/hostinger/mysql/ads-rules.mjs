/** Rules for ad campaigns (Meta Ads, Google Ads) that need no database: who may change or run a campaign,
 * what a finished campaign must contain, money units and how an ad lead reads in Lead Desk. */

export const AD_WORK_TYPE = 'ad_campaign';
export const AD_PROVIDERS = ['meta', 'google'];
export const META_OBJECTIVES = ['leads', 'traffic'];
/** Meta asks every advertiser whether the ad is about housing, jobs, credit or politics. 'none' is an answer, never a default. */
export const META_CATEGORIES = ['none', 'housing', 'employment', 'credit', 'social_issues'];
export const META_CTAS = ['LEARN_MORE', 'SIGN_UP', 'GET_QUOTE', 'APPLY_NOW', 'SUBSCRIBE'];
export const KEYWORD_MATCHES = ['broad', 'phrase', 'exact'];
export const AD_IMAGE_MIMES = ['image/jpeg', 'image/png'];
export const AD_IMAGE_MAX_BYTES = 8 * 1024 * 1024;

/** Task stages in which the Manager's approval has been given. */
const APPROVED = ['approved', 'scheduled', 'published', 'completed'];
export const taskApproved = (status) => APPROVED.includes(status);

/** Only the assigned employee prepares the campaign, while their task is in progress and nothing was sent to the platform. */
export const canEditCampaign = ({ employee, taskStatus, campaignStatus }) => Boolean(employee) && taskStatus === 'in_progress' && (campaignStatus ?? 'draft') === 'draft';

/** Launch, pause and resume belong to the person who reviews the task (Manager, Head, Super Admin), and only after approval.
 * `stale` marks a launch that stopped half-way more than ten minutes ago, which may be tried again. */
export function canRunCampaign(op, { manager, taskStatus, campaignStatus, stale = false }) {
  if (!manager || !taskApproved(taskStatus)) return false;
  if (op === 'launch') return ['draft', 'failed'].includes(campaignStatus) || (campaignStatus === 'launching' && stale);
  if (op === 'pause') return campaignStatus === 'active';
  if (op === 'resume') return campaignStatus === 'paused';
  return false;
}

const ZERO_DECIMAL = new Set(['CLP', 'COP', 'CRC', 'HUF', 'ISK', 'IDR', 'JPY', 'KRW', 'PYG', 'TWD', 'VND']);
/** Meta takes budgets in the currency's smallest unit (paise for rupees); a few currencies have none. */
export const minorUnits = (amount, currency) => (ZERO_DECIMAL.has(currency) ? Math.round(amount) : Math.round(amount * 100));
/** Google takes budgets in millionths of the currency. */
export const microUnits = (amount) => Math.round(amount * 100) * 10000;

const isDay = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const https = (value) => { try { return new URL(value).protocol === 'https:'; } catch { return false; } };
const filled = (list) => (Array.isArray(list) ? list.map((v) => String(v).trim()).filter(Boolean) : []);

/** What is still missing before a campaign can be submitted for approval, in plain words; empty when it is complete.
 * `today` is the current day in India ('YYYY-MM-DD'). */
export function campaignProblems(draft, today) {
  const missing = [];
  if (!draft || !AD_PROVIDERS.includes(draft.provider)) return ['Choose Meta Ads or Google Ads.'];
  if (String(draft.name ?? '').trim().length < 3) missing.push('Give the campaign a name.');
  if (!(Number(draft.dailyBudget) > 0)) missing.push('Enter the daily budget.');
  if (!isDay(draft.startDate)) missing.push('Choose the start date.');
  else if (today && draft.startDate < today) missing.push('The start date has passed. Choose today or a later day.');
  if (draft.endDate && (!isDay(draft.endDate) || (isDay(draft.startDate) && draft.endDate < draft.startDate))) missing.push('The end date must be on or after the start date.');
  if (!Array.isArray(draft.locations) || draft.locations.length === 0) missing.push('Add at least one location to show the ad in.');
  const x=draft.advanced??{};
  if(x.pause&&!x.dayLimit&&!x.monthLimit&&!x.maxCpl) missing.push('Choose a spending or lead cost threshold.');
  if(draft.provider==='meta'){
    if(x.secondAudience&&(!x.variant||!x.audiences||draft.specialCategory!=='none'||x.audiences.split(',').some(v=>x.secondAudience.split(',').includes(v))||x.secondAudience.split(',').some(v=>x.exclude?.split(',').includes(v))))missing.push('Choose two different, non-excluded audiences, standard category and a second text.');
    if(draft.specialCategory!=='none'&&(x.interests||x.audiences||x.exclude))missing.push('Remove advanced audience targeting for a special category.');
    if([x.post,x.video,x.cards?.length,x.contact].filter(Boolean).length>1)missing.push('Choose one creative type or contact action.');
    if((x.post||x.contact||x.cards?.length)&&draft.objective!=='traffic')missing.push('Use Traffic for this creative.');
    if(x.post&&(!x.post.startsWith(draft.pageId+'_')||x.variant))missing.push('Use a post from this Page without a text variant.');
    if(x.contact&&!/^\d{8,15}$/.test(x.phone??''))missing.push('Enter a contact number with country code.');
    if(x.placement==='reels'&&!x.video)missing.push('Use a Meta video ID for Reels.');
    if(x.cards?.length&&new Set([draft.imageFileId,...x.cards]).size!==x.cards.length+1)missing.push('Use different images for each card.');
  } else {
    if(x.negative?.split(',').some(s=>s.trim().length>80))missing.push('Limit each negative keyword to 80 characters.');
    if(x.channel&&(!x.landscape||!x.square||!x.logo||!x.business?.trim()||!x.longTitle?.trim()))missing.push('Complete business, long headline and all three asset fields.');
    if(x.channel&&[x.landscape,x.square,x.logo].some(s=>s?.includes(',')))missing.push('Use one asset ID per field.');
    if(x.channel&&x.negative?.trim())missing.push('Clear Search negative keywords for this channel.');
    if(x.channel==='pmax'&&x.audiences)missing.push('Clear Search/Display user lists for Performance Max.');
  }
  const needsLink = draft.provider === 'google' || draft.objective === 'traffic';
  if (needsLink && !draft.useEnquiryForm && !https(draft.landingUrl)) missing.push('Enter the https page the ad opens, or use the CRM enquiry form.');
  if (draft.provider === 'meta') {
    if (!META_OBJECTIVES.includes(draft.objective)) missing.push('Choose what the campaign is for.');
    if (!META_CATEGORIES.includes(draft.specialCategory)) missing.push('Answer the special ad category question.');
    if (!draft.pageId) missing.push('Choose the Facebook Page the ad runs from.');
    if (draft.objective === 'leads' && !draft.leadFormId) missing.push('Choose the lead form.');
    if (!String(draft.primaryText ?? '').trim()) missing.push('Write the ad text.');
    if (!String(draft.headline ?? '').trim()) missing.push('Write the headline.');
    if (!draft.imageFileId && !x.post) missing.push('Choose the ad image (JPG or PNG uploaded to this task).');
    if (!META_CTAS.includes(draft.cta)) missing.push('Choose the button text.');
    const min = Number(draft.ageMin), max = Number(draft.ageMax);
    if (!(min >= 18 && max <= 65 && min <= max)) missing.push('Set an age range between 18 and 65.');
  } else {
    if (filled(draft.headlines).length < 3) missing.push('Write at least 3 headlines.');
    if (filled(draft.descriptions).length < 2) missing.push('Write at least 2 descriptions.');
    if (!x.channel && filled(draft.keywords).length < 1) missing.push('Add at least one keyword.');
    if (!KEYWORD_MATCHES.includes(draft.keywordMatch)) missing.push('Choose how keywords match searches.');
    if (draft.notPolitical !== true) missing.push('Confirm that this is not political advertising.');
  }
  return missing;
}

const PROVIDER_NAMES = { meta: 'Meta Ads', google: 'Google Ads' };
export const providerName = (provider) => PROVIDER_NAMES[provider] ?? 'Ads';
/** How Lead Desk names where an ad lead came from. */
export const adSource = (provider, name) => `${providerName(provider)} · ${String(name || 'Campaign').trim()}`.slice(0, 300);

/** A Meta lead form answer as a lead: name, phone, email, city, and every other answer kept as a note. */
export function leadFromFields(fieldData) {
  const answers = new Map();
  for (const field of Array.isArray(fieldData) ? fieldData : []) {
    const key = String(field?.name ?? '').toLowerCase();
    const value = Array.isArray(field?.values) ? field.values.map((v) => String(v)).join(', ').trim() : '';
    if (key && value) answers.set(key, value.slice(0, 500));
  }
  const take = (...keys) => { for (const key of keys) { const value = answers.get(key); if (value) { answers.delete(key); return value; } } return ''; };
  const full = take('full_name', 'name');
  const first = take('first_name'), last = take('last_name');
  const name = (full || [first, last].filter(Boolean).join(' ')).slice(0, 300);
  const phone = take('phone_number', 'phone'), email = take('email', 'work_email').toLowerCase(), city = take('city');
  const notes = [...answers.entries()].map(([key, value]) => `${key.replaceAll('_', ' ')}: ${value}`).join('\n').slice(0, 3000);
  return { name: name || phone || email || 'Ad lead', phone, email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : '', city, notes };
}

/** A launch that has sat in "launching" for more than ten minutes stopped half-way and may be started again. */
export const launchStale = (updatedAt, now) => now.getTime() - new Date(updatedAt).getTime() > 10 * 60000;
