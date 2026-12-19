import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { recordOf, recordsOf, textOr, textOrNull } from "@/lib/checked";

const schema = z.object({ projectId: z.string().uuid() });

export interface PaymentStatus {
  fullyPaid: boolean;
  stages: { id: string; stage: string; status: string; due_date: string | null; paid_at: string | null; request_status: string | null }[];
}
export interface ClosureChecks {
  tasksComplete: boolean;
  issuesClear: boolean;
  duesClear: boolean;
  headAssigned: boolean;
  dateSet: boolean;
}

export const getPaymentStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => schema.parse(input))
  .handler(async ({ data, context }): Promise<PaymentStatus> => {
    const { data: status, error } = await context.supabase.rpc("project_payment_status", { _project: data.projectId });
    if (error) throw new Error(error.message);
    const row = recordOf(status);
    return {
      fullyPaid: row["fullyPaid"] === true,
      stages: recordsOf(row["stages"]).map((stage) => ({
        id: textOr(stage["id"], ""),
        stage: textOr(stage["stage"], ""),
        status: textOr(stage["status"], ""),
        due_date: textOrNull(stage["due_date"]),
        paid_at: textOrNull(stage["paid_at"]),
        request_status: textOrNull(stage["request_status"]),
      })),
    };
  });

export const getClosureChecks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => schema.parse(input))
  .handler(async ({ data, context }): Promise<ClosureChecks> => {
    const { data: checks, error } = await context.supabase.rpc("get_execution_closure_checks", { _project: data.projectId });
    if (error) throw new Error(error.message);
    const row = recordOf(checks);
    return {
      tasksComplete: row["tasksComplete"] === true,
      issuesClear: row["issuesClear"] === true,
      duesClear: row["duesClear"] === true,
      headAssigned: row["headAssigned"] === true,
      dateSet: row["dateSet"] === true,
    };
  });