import { useQuery } from "@tanstack/react-query";
import { hostingerOps, useCrmFn } from "@/lib/crm/hostinger-ops";
import { createFileRoute } from "@tanstack/react-router";
import { AlertTriangle } from "lucide-react";

import { AppShell } from "@/components/crm/AppShell";
import { EscalationsPanel } from "@/components/crm/EscalationsPanel";
import { PageHeader } from "@/components/crm/PageHeader";
import { db } from "@/lib/crm/db";
import { listEscalations } from "@/lib/escalations.functions";

export const Route = createFileRoute("/_authenticated/escalations")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Escalations — Interior Home Expert CRM" },
      {
        name: "description",
        content:
          "Customer-raised project issues, flagged red until the customer confirms the fix.",
      },
      { property: "og:title", content: "Escalations — Interior Home Expert CRM" },
      {
        property: "og:description",
        content:
          "Customer-raised project issues, flagged red until the customer confirms the fix.",
      },
    ],
  }),
  component: EscalationsPage,
});

function EscalationsPage() {
  const list = useCrmFn(listEscalations, hostingerOps.listEscalations);
  const escalationsQuery = useQuery({
    queryKey: ["escalations"],
    queryFn: () => list({ data: {} }),
  });
  const projectsQuery = useQuery({
    queryKey: ["projects"],
    queryFn: () => db.listProjects(),
  });

  const escalations = escalationsQuery.data ?? [];
  const projects = projectsQuery.data ?? [];
  const openCount = escalations.filter((e) => e.status !== "closed").length;

  const projectIds = Array.from(new Set(escalations.map((e) => e.project_id)));
  const nameOf = (id: string) =>
    projects.find((p) => p.id === id)?.name || "Project";

  return (
    <AppShell>
      <PageHeader
        eyebrow="Service"
        title="Escalations"
        subtitle={
          openCount > 0
            ? `${openCount} issue${openCount === 1 ? "" : "s"} still open — an issue closes only when the customer confirms it.`
            : "No open issues. Customers raise these from their portal."
        }
      />

      <div className="mt-8 space-y-3">
        {escalationsQuery.isLoading && (
          <p className="loading-state text-muted-foreground text-sm">Loading…</p>
        )}
        {!escalationsQuery.isLoading && projectIds.length === 0 && (
          <p className="text-muted-foreground text-sm">
            Nothing escalated yet. Customers can raise an issue any time from their
            project portal, and it shows up here in red for the whole team.
          </p>
        )}
        {projectIds.map((pid) => {
          const open = escalations.filter(
            (e) => e.project_id === pid && e.status !== "closed",
          ).length;
          return (
            <article key={pid} className="panel-interactive p-5 sm:p-6">
              <h2 className="text-section flex flex-wrap items-center gap-2">
                {nameOf(pid)}
                {open > 0 && (
                  <span className="bg-destructive/10 text-destructive inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold">
                    <AlertTriangle className="size-3.5" /> {open} open
                  </span>
                )}
              </h2>
              <EscalationsPanel projectId={pid} mode="team" />
            </article>
          );
        })}
      </div>
    </AppShell>
  );
}
