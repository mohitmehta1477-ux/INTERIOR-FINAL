import { getRouteApi } from "@tanstack/react-router";
import { useMountTime } from "@/hooks/use-today";
import { addDays, indiaDay, isDay, presetRange, rangePreset, type DayRange, type RangePreset } from "@/lib/crm/social-insights";
import { patchSearch, type SocialSearch } from "../search";

const route = getRouteApi("/_authenticated/social-media");
const MAX_DAYS = 366;
const span = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;

/** Why a pair of custom dates cannot be used, or null when it can. */
export function customProblem(from: string | undefined, to: string | undefined): string | null {
  if (!isDay(from) || !isDay(to)) return "Choose both dates.";
  if (from > to) return "The first date must be on or before the last.";
  return span(from, to) > MAX_DAYS ? "Choose at most 366 days." : null;
}

/** The dashboard's filters, kept in the address. Changing a filter goes back to the first page of a list. */
export function useInsightFilters() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const today = indiaDay(useMountTime().getTime());
  const preset: RangePreset = rangePreset(search.range);
  const fallback: DayRange = { from: addDays(today, -29), to: today };
  const problem = preset === "custom" ? customProblem(search.from, search.to) : null;
  const custom: DayRange | null = preset === "custom" && !problem && isDay(search.from) && isDay(search.to) ? { from: search.from, to: search.to } : null;
  const range: DayRange = custom ?? presetRange(preset, today) ?? fallback;
  const set = (changes: SocialSearch) => void navigate({ to: ".", search: (prev) => patchSearch(prev, changes), replace: true, resetScroll: false });
  return { search, today, preset, range, problem, set };
}
