import type { AdDraft, AdProvider, GoogleDraft, MetaDraft } from "@/lib/crm/social-ads";

/** Plain-language wording for ad campaigns, shared by the list, the task window, the report and the settings. */
export const AD_PROVIDER_NAMES: Record<AdProvider, string> = { meta: "Meta Ads", google: "Google Ads" };
export const adProviderName = (provider: string | null) => (provider === "meta" || provider === "google" ? AD_PROVIDER_NAMES[provider] : "Not chosen");

const STATUS: Record<string, { label: string; variant: "default" | "secondary" | "outline" | "destructive" }> = {
  not_prepared: { label: "Not prepared", variant: "outline" },
  draft: { label: "Prepared, not launched", variant: "secondary" },
  launching: { label: "Launching…", variant: "secondary" },
  active: { label: "Running", variant: "default" },
  paused: { label: "Paused", variant: "outline" },
  failed: { label: "Launch failed", variant: "destructive" },
};
export const adStatus = (status: string) => STATUS[status] ?? { label: status, variant: "outline" as const };

const REASONS: Record<string, string> = {
  auth: "The ad account's sign-in was rejected. Ask the Super Admin to press Reconnect in API settings.",
  permission: "The ad account or app does not have permission for this. For Meta, the app needs permission to manage ads; for Google, the developer token must be approved.",
  "rate-limit": "The platform is limiting requests right now. Try again in a few minutes.",
  refused: "The platform refused the request.",
  network: "The platform could not be reached. Try again.",
  "not-connected": "The ad account is not connected.",
};
export const adFailureText = (reason: string | null | undefined, detail?: string | null) => {
  if (!reason) return "";
  const base = REASONS[reason] ?? "The platform refused the request.";
  return detail ? `${base} It said: “${detail}”` : base;
};

export const META_CATEGORY_OPTIONS: readonly (readonly [string, string])[] = [
  ["none", "None of these"], ["housing", "Housing (sale, rent, home loans, real estate services)"], ["employment", "Employment (jobs, internships)"],
  ["credit", "Financial products and services (loans, credit, insurance)"], ["social_issues", "Social issues, elections or politics"],
];
export const META_CTA_OPTIONS: readonly (readonly [string, string])[] = [["GET_QUOTE", "Get quote"], ["LEARN_MORE", "Learn more"], ["SIGN_UP", "Sign up"], ["APPLY_NOW", "Apply now"], ["SUBSCRIBE", "Subscribe"]];
export const MATCH_OPTIONS: readonly (readonly ["broad" | "phrase" | "exact", string])[] = [["phrase", "Phrase match (searches that include the meaning)"], ["exact", "Exact match (searches with the same meaning)"], ["broad", "Broad match (related searches too)"]];

const base = { name: "", dailyBudget: 0, startDate: "", endDate: "", locations: [], landingUrl: "", useEnquiryForm: false };
export const blankMeta = (): MetaDraft => ({ ...base, provider: "meta", objective: "leads", specialCategory: "", pageId: "", leadFormId: "", leadFormName: "", ageMin: 25, ageMax: 60, gender: "all", primaryText: "", headline: "", description: "", cta: "GET_QUOTE", imageFileId: "" });
export const blankGoogle = (): GoogleDraft => ({ ...base, useEnquiryForm: true, provider: "google", headlines: ["", "", ""], descriptions: ["", ""], keywords: [], keywordMatch: "phrase", notPolitical: false });
/** A new draft for the other platform keeps what both share: name, budget, dates and landing page (never locations, whose IDs differ). */
export function switchProvider(draft: AdDraft, provider: AdProvider): AdDraft {
  if (draft.provider === provider) return draft;
  const shared = { name: draft.name, dailyBudget: draft.dailyBudget, startDate: draft.startDate, endDate: draft.endDate, landingUrl: draft.landingUrl };
  return provider === "meta" ? { ...blankMeta(), ...shared } : { ...blankGoogle(), ...shared };
}

export const money = (amount: number, currency: string) => `${currency ? `${currency} ` : ""}${amount.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
export const figure = (value: number) => value.toLocaleString();
/** Spend for each lead that reached Lead Desk, or a dash while there is none. */
export const costPerLead = (spend: number, leads: number, currency: string) => (leads > 0 ? money(Math.round((spend / leads) * 100) / 100, currency) : "—");
/** Clicks out of impressions, or a dash before the ad was shown. */
export const clickRate = (clicks: number, impressions: number) => (impressions > 0 ? `${(Math.round((clicks / impressions) * 10000) / 100).toLocaleString()}%` : "—");
/** Confirmed revenue for each unit spent. Shown only when both are known and something was spent. */
export const returnOnSpend = (revenue: number | undefined, spend: number, currency: string) => (currency === "INR" && revenue !== undefined && spend > 0 ? `${(Math.round((revenue / spend) * 100) / 100).toLocaleString()}×` : "—");
/** A figure the platform never reported reads "Not available", never zero. */
export const optionalFigure = (value: number | null | undefined) => (value === null || value === undefined ? "Not available" : figure(value));
