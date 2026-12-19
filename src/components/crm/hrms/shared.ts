import { useQuery } from "@tanstack/react-query";

import { db } from "@/lib/crm/db";
import type { Employee } from "@/lib/crm/types";

/** Shared field/panel classes so every HRMS tab looks identical. */
export const field =
  "border-border bg-card hover:border-foreground/20 focus-visible:border-primary/40 focus-visible:ring-primary/10 h-11 w-full rounded-lg border px-3.5 text-sm transition-all duration-300 outline-none focus-visible:ring-4";
export const card = "panel p-6";

export function useEmployees() {
  return useQuery({ queryKey: ["employees"], queryFn: () => db.listEmployees() });
}

export function nameOf(list: Employee[] | undefined, id: string | null) {
  if (!id) return "—";
  return list?.find((e) => e.id === id)?.full_name || "Unknown";
}
