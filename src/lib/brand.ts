/**
 * Brand constants. The logo lives at public/logo.png so it travels with the
 * codebase (no CDN pointer, no project-specific asset id) — copying this repo
 * anywhere keeps the logo working.
 */
export const BRAND_NAME = "Interior Home Expert";

/** Logo path for in-app usage (served from /public). */
export const LOGO_URL = "/logo.png";

/** Public site origin, used for absolute URLs inside emails. */
export function siteOrigin(): string {
  const env =
    process.env["SITE_URL"] ??
    process.env["PUBLIC_SITE_URL"] ??
    process.env["VITE_SITE_URL"];
  return (env ?? "https://cloud-sath-karo.lovable.app").replace(/\/$/, "");
}

/** Absolute logo URL for emails (image tags need a full https URL). */
export function emailLogoUrl(): string {
  return `${siteOrigin()}${LOGO_URL}`;
}

/** Address shown on the public Privacy Policy and Terms of Service pages. */
export const CONTACT_EMAIL = "sales@interiorhomeexpert.com";

/** Date shown as "Last updated" on the public legal pages. */
export const LEGAL_UPDATED = "17 December 2026";
