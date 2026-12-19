import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { Badge } from "@/components/ui/badge";
import { getActivePaymentStage } from "@/lib/payments.functions";

const inr = (n: number) =>
  "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n || 0);

type BadgeTone = "success" | "warning" | "info" | "secondary";

/** Maps the approval / stage state onto a label and a semantic badge tone. */
function approvalLabel(
  status: string | null,
  assignedName: string | null,
): { text: string; tone: BadgeTone } {
  switch (status) {
    case "paid":
    case "approved":
      return { text: status === "paid" ? "payment received" : "approved by Finance", tone: "success" };
    case "assigned":
      return {
        text: `approval pending with ${assignedName ?? "Finance"}`,
        tone: "info",
      };
    case "pending":
      return { text: "awaiting Finance assignment", tone: "warning" };
    case "rejected":
      return { text: "rejected by Finance", tone: "secondary" };
    default:
      return { text: "no approval raised yet", tone: "warning" };
  }
}

/**
 * Compact "where the money is right now" strip: which stage the project sits
 * on, its amount, and the finance approval state for it.
 */
export function ActiveStageBanner({ projectId }: { projectId: string }) {
  const fetchStage = useServerFn(getActivePaymentStage);
  const stageQuery = useQuery({
    queryKey: ["active-payment-stage", projectId],
    queryFn: () => fetchStage({ data: { projectId } }),
  });

  const data = stageQuery.data;
  if (!data || data.totalStages === 0 || !data.active) return null;

  const stageNumber = Math.min(data.paidStages + 1, data.totalStages);
  const status = data.approval?.status ?? (data.active.status === "paid" ? "paid" : null);
  const { text, tone } = approvalLabel(status, data.approval?.assignedName ?? null);

  return (
    <div className="border-border bg-card shadow-soft mt-4 flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-md border px-3 py-2 text-sm">
      <span className="text-foreground font-medium">
        Stage {stageNumber} of {data.totalStages}
      </span>
      <span className="text-muted-foreground">·</span>
      <span className="text-foreground">
        {data.active.stage?.trim() || "Milestone"} {inr(data.active.amount)}
      </span>
      <span className="text-muted-foreground">·</span>
      <Badge variant={tone}>{text}</Badge>
      {data.active.dueDate && (
        <span className="text-muted-foreground ml-auto text-xs">
          due {new Date(data.active.dueDate).toLocaleDateString("en-IN")}
        </span>
      )}
    </div>
  );
}
