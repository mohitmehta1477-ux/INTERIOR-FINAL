/** The values the Social Media page keeps in its address, so a filtered view can be reloaded, bookmarked and shared. */
export const SOCIAL_SEARCH_KEYS = ["tab", "sub", "status", "connect", "result", "month", "person", "work", "type", "platform", "from", "to", "range", "view", "metric", "q", "kind", "only", "sort", "dir", "page"] as const;
export type SocialSearchKey = (typeof SOCIAL_SEARCH_KEYS)[number];
export type SocialSearch = Partial<Record<SocialSearchKey, string>>;

/** Reads the address. The router turns "2" into a number, so numbers are kept as text. */
export function socialSearch(raw: Record<string, unknown>): SocialSearch {
  const out: SocialSearch = {};
  for (const key of SOCIAL_SEARCH_KEYS) {
    const value = raw[key];
    if (typeof value === "string" && value) out[key] = value;
    else if (typeof value === "number" && Number.isFinite(value)) out[key] = String(value);
  }
  return out;
}

/** The address with some values changed; an empty value removes its key. */
export function patchSearch(prev: SocialSearch, changes: SocialSearch): SocialSearch {
  const next: SocialSearch = { ...prev };
  for (const key of SOCIAL_SEARCH_KEYS) {
    const value = changes[key];
    if (value === undefined) continue;
    if (value === "") delete next[key];
    else next[key] = value;
  }
  return next;
}
