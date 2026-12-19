import { useQuery } from "@tanstack/react-query";

import { useCurrentUser } from "@/components/crm/AppShell";
import { supabase } from "@/integrations/supabase/client";
import { toText } from "@/lib/checked";

/** Roles allowed to see project money. */
export const MONEY_ROLES = [
  "super_admin",
  "finance_head",
  "finance_manager",
  "finance_executive",
  "sales_head",
  "sales_executive",
];

export function useCanSeeMoney() {
  const me = useCurrentUser();
  return (me.data?.roles ?? []).some((r) => MONEY_ROLES.includes(r));
}

export interface TaskCount {
  total: number;
  done: number;
  percent: number;
}

/** Task completion per project (only rows the user may see). */
export function useTaskProgress() {
  return useQuery({
    queryKey: ["project-task-progress"],
    queryFn: async () => {
      const { data } = await supabase.from("project_tasks").select("project_id, status");
      const map: Record<string, TaskCount> = {};
      for (const r of data ?? []) {
        const m = (map[r.project_id] ??= { total: 0, done: 0, percent: 0 });
        m.total += 1;
        if (r.status === "done") m.done += 1;
      }
      for (const m of Object.values(map)) m.percent = Math.round((m.done / m.total) * 100);
      return map;
    },
  });
}

export function lateDaysOf(endDate: string | null | undefined, status: string | null | undefined) {
  const today = new Date().toISOString().slice(0, 10);
  const closed = ["completed", "closed", "cancelled"].includes(toText(status ?? ""));
  return endDate && !closed && endDate < today
    ? Math.round((Date.parse(today) - Date.parse(endDate)) / 86400000)
    : 0;
}
