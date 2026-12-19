import { isFilledString } from "@/lib/checked";
/**
 * Lead idleness rules shared by the UI and the alert job.
 *
 * A lead is "idle" when nobody logged an update and no next follow-up date is
 * set. One full day idle → warn (yellow). Two days or more → late (red) and the
 * sales head gets a special notification.
 */
export type StaleLevel = "ok" | "warn" | "late";

export const WARN_AFTER_DAYS = 1;
export const LATE_AFTER_DAYS = 2;

const DAY = 86_400_000;

export function idleDays(lastTouchIso: string, now: Date = new Date()): number {
  const then = new Date(lastTouchIso).getTime();
  if (Number.isNaN(then)) return 0;
  return Math.floor((now.getTime() - then) / DAY);
}

/** Latest moment somebody touched the lead. */
export function lastTouchAt(
  lead: { created_at: string; updated_at?: string | null },
  lastActivityAt: string | null,
): string {
  const candidates = [lead.created_at, lastActivityAt].filter(isFilledString);
  return candidates.toSorted((a, b) => b.localeCompare(a))[0] ?? lead.created_at;
}

export function staleLevel(input: {
  lead: {
    created_at: string;
    next_follow_up?: string | null;
    status: string;
  };
  lastActivityAt: string | null;
  closed: boolean;
  now?: Date;
}): { level: StaleLevel; days: number } {
  const { lead, lastActivityAt, closed } = input;
  const now = input.now ?? new Date();
  if (closed) return { level: "ok", days: 0 };
  // A scheduled follow-up means the executive has already planned the next step.
  if (lead.next_follow_up) return { level: "ok", days: 0 };
  const days = idleDays(lastTouchAt(lead, lastActivityAt), now);
  if (days >= LATE_AFTER_DAYS) return { level: "late", days };
  if (days >= WARN_AFTER_DAYS) return { level: "warn", days };
  return { level: "ok", days };
}

/** Tailwind tone for a card / name chip at each level. */
export const staleCardTone: Record<StaleLevel, string> = {
  ok: "",
  warn: "ring-2 ring-amber-400/60 bg-amber-50/50 dark:bg-amber-500/5",
  late: "ring-2 ring-destructive/50 bg-destructive/5",
};

export const staleChipTone: Record<StaleLevel, string> = {
  ok: "bg-secondary text-secondary-foreground",
  warn: "bg-amber-400/20 text-amber-700 dark:text-amber-400",
  late: "bg-destructive/15 text-destructive",
};

export function staleLabel(level: StaleLevel, days: number): string {
  if (level === "ok") return "";
  const d = `${days} day${days === 1 ? "" : "s"}`;
  return level === "late" ? `No update for ${d}` : `Idle ${d}`;
}
