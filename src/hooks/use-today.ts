import { useState } from "react";

/** Today's date as YYYY-MM-DD, as form defaults and overdue checks use it. */
export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Today's date, read once when the component mounts so rendering stays pure. */
export function useToday(): string {
  const [today] = useState(todayIso);
  return today;
}

function currentDate(): Date {
  return new Date();
}

/** The time the component mounted, for greetings and date labels. */
export function useMountTime(): Date {
  const [now] = useState(currentDate);
  return now;
}
