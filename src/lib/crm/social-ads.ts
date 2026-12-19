import { socialRequest } from "./social";

/** Meta Ads and Google Ads inside Social Media & Marketing. Every call is checked again on the server. */
export type AdProvider = "meta" | "google";
export interface AdLocation { id: string; name: string; country: string }
export interface Advanced { secondAudience?:string;secondPercent?:number; interests?:string;audiences?:string;exclude?:string;placement?:string;video?:string;post?:string;cards?:string[];variant?:string;phone?:string;contact?:string;negative?:string;bid?:string;channel?:string;landscape?:string;square?:string;logo?:string;business?:string;longTitle?:string;costs?:number;dayLimit?:number;monthLimit?:number;maxCpl?:number;pause?:boolean }
interface DraftBase {advanced?:Advanced|undefined; /** The ad account the campaign runs from; empty or absent means the platform's first connected account. */ accountId?: string|undefined; name: string; dailyBudget: number; startDate: string; endDate: string; locations: AdLocation[]; landingUrl: string; useEnquiryForm: boolean }
export interface MetaDraft extends DraftBase {
  provider: "meta"; objective: "leads" | "traffic"; specialCategory: string; pageId: string; leadFormId: string; leadFormName: string;
  ageMin: number; ageMax: number; gender: "all" | "male" | "female"; primaryText: string; headline: string; description: string; cta: string; imageFileId: string;
}
export interface GoogleDraft extends DraftBase { provider: "google"; headlines: string[]; descriptions: string[]; keywords: string[]; keywordMatch: "broad" | "phrase" | "exact"; notPolitical: boolean }
export type AdDraft = MetaDraft | GoogleDraft;

export interface AdTotals { impressions: number; clicks: number; spend: number; results: number; leads: number }
export interface AdCampaignDetail {
  adTask: boolean;
  /** False until the ads tables are imported on the hosting. */
  ready?: boolean;
  taskId?: string;
  taskStatus?: string;
  campaign?: { id: string; provider: AdProvider; name: string; status: string; draft: AdDraft | null; link: string | null; currency: string; launchedAt: string | null; lastError: string | null; lastErrorDetail: string | null; syncedAt: string | null; totals: AdTotals } | null;
  problems?: string[];
  canEdit?: boolean;
  isAssignee?: boolean;
  can?: { launch: boolean; pause: boolean; resume: boolean; requestBudget?: boolean; decideBudget?: boolean };
  budgetRequest?: AdBudgetRequest | null;
  accounts?: { provider: AdProvider; accountId?: string; accountName: string; currency: string; needsReconnect: boolean; pages?: { id: string; name: string }[] }[];
  pages?: { id: string; name: string }[];
  images?: { id: string; name: string }[];
}
/** A request to raise a launched campaign's daily budget, waiting for a reviewer who did not ask for it. */
export interface AdBudgetRequest { id: string; campaignId: string; from: number; to: number; reason: string; requestedBy: string; requester: string | null; failure: string | null; createdAt: string | null }
export interface AdCampaignRow {
  taskId: string; taskTitle: string; taskStatus: string; deadline: string | null; assigneeId: string; assignee: string | null; prepared: boolean; provider: AdProvider | null;
  name: string; status: string; currency: string; dailyBudget: number; startDate: string; endDate: string; launchedAt: string | null; lastError: string | null; syncedAt: string | null;
  impressions: number; clicks: number; spend: number; leads: number; budgetRequest?: AdBudgetRequest | null;
}
/** A campaign created directly at Meta or Google. Read-only here; only the Head and the Super Admin receive any. */
export interface OutsideCampaign { id: string; provider: AdProvider; accountId: string; accountName: string | null; name: string; status: string; kind: string; currency: string; dailyBudget: number; syncedAt: string | null; impressions: number; clicks: number; spend: number; leads: number }
export interface AdCampaignList { ready: boolean; canManage: boolean; userId: string; accounts: { provider: AdProvider; accountId?: string; accountName: string; needsReconnect: boolean }[]; campaigns: AdCampaignRow[]; external?: OutsideCampaign[] }
export interface AdOption { id: string; name: string; country?: string }
export interface AdOptions { ok: boolean; items: AdOption[]; reason?: string; detail?: string }
export interface AdRunResult { ok: boolean; status?: string; reason?: string; detail?: string }
export interface AdFigures { impressions: number; clicks: number; spend: number; leads: number; dailyBudget?: number; conversions?: number | null; revenue?: number }
export interface AdReport {
  trends?: { day: string; currency: string | null; spend: number | null; leads: number | null }[];
  ready: boolean; from: string; to: string;
  /** conversions is null when the platform's figures were never read; revenue is payments Finance confirmed for the campaign's Lead Desk leads. */
  totals: (AdFigures & { provider: AdProvider; currency: string; campaigns: number })[];
  campaigns: (AdFigures & { taskId: string; provider: AdProvider; name: string; status: string; currency: string; assignee: string | null; syncedAt?: string | null; /** Created directly at the platform, not from a CRM task. */ outside?: boolean; account?: string | null })[];
}
export interface AdAccountStatus { accountId: string; accountName: string; currency: string; connectedAt: string | null; tokenExpiresAt: string | null; lastSyncAt: string | null; lastError: string | null; needsReconnect: boolean }
export interface AdAccounts { ready: boolean; encryptionReady: boolean; developerTokenSavedAt: string | null; providers: { provider: AdProvider; appSaved: boolean; redirectUri: string; account: AdAccountStatus | null; /** Every authorised account of the platform. */ accounts?: AdAccountStatus[] }[] }
export interface AdRefresh { campaigns: { id: string; ok: boolean; leads?: number; reason?: string }[]; /** Accounts read for campaigns made outside the CRM. */ accounts?: { provider: AdProvider; accountId: string; ok: boolean; campaigns?: number; leads?: number; reason?: string }[] }

export const adsApi = {
  list: () => socialRequest<AdCampaignList>("ads-campaigns"),
  campaign: (taskId: string) => socialRequest<AdCampaignDetail>("ads-campaign", { taskId }),
  save: (data: { taskId: string; draft: AdDraft }) => socialRequest<{ saved: boolean; problems: string[] }>("ads-save", data),
  run: (data: { taskId: string; op: "launch" | "pause" | "resume" }) => socialRequest<AdRunResult>("ads-run", data),
  forms: (data: { taskId: string; pageId: string; accountId?: string }) => socialRequest<AdOptions>("ads-options", { kind: "forms", ...data }),
  locations: (data: { taskId: string; provider: AdProvider; q: string; accountId?: string }) => socialRequest<AdOptions>("ads-options", { kind: "locations", ...data }),
  report: (data: { from?: string; to?: string }) => socialRequest<AdReport>("ads-report", data),
  refresh: () => socialRequest<AdRefresh>("ads-refresh"),
  requestBudget: (data: { taskId: string; dailyBudget: number; reason: string }) => socialRequest<{ id: string }>("ads-budget-request", data),
  decideBudget: (data: { id: string; approve: boolean }) => socialRequest<AdRunResult & { dailyBudget?: number }>("ads-budget-decide", data),
  accounts: () => socialRequest<AdAccounts>("ads-accounts"),
  saveToken: (developerToken: string) => socialRequest<{ saved: boolean }>("ads-save-token", { developerToken }),
  connectStart: (provider: AdProvider) => socialRequest<{ url: string }>("ads-connect-start", { provider }),
  connectOptions: (provider: AdProvider) => socialRequest<{ options: { id: string; name: string; detail: string }[] }>("ads-connect-options", { provider }),
  connectChoose: (data: { provider: AdProvider; accountId: string }) => socialRequest<{ connected: boolean; accountName: string }>("ads-connect-choose", data),
  disconnect: (data: { provider: AdProvider; accountId: string }) => socialRequest<{ disconnected: boolean; revoked: boolean }>("ads-disconnect", data),
};
