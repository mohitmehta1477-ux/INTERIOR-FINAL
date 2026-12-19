import { isHostingerBackend } from '@/lib/crm/backend';
import { HostingerProjectDesk } from '@/components/crm/HostingerProjects';
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, ChevronRight } from "lucide-react";

import { AppShell } from "@/components/crm/AppShell";
import { PageHeader } from "@/components/crm/PageHeader";
import { Progress } from "@/components/ui/progress";
import { listEscalations } from "@/lib/escalations.functions";
import { db } from "@/lib/crm/db";
import { lateDaysOf, useCanSeeMoney, useTaskProgress } from "@/lib/crm/project-progress";
import { inr } from "@/lib/crm/money";
import { toNumber } from "@/lib/checked";

export const Route = createFileRoute("/_authenticated/projects")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Projects — Interior Home Expert CRM" },
      {
        name: "description",
        content: "Live projects with progress, team, dates and open issues.",
      },
      { property: "og:title", content: "Projects — Interior Home Expert CRM" },
      {
        property: "og:description",
        content: "Live projects with progress, team, dates and open issues.",
      },
    ],
  }),
  component: () => isHostingerBackend ? <HostingerProjectDesk /> : <ProjectsPage />,
});

function ProjectsPage() {
  const listEsc = useServerFn(listEscalations);
  const escalationsQuery = useQuery({
    queryKey: ["escalations"],
    queryFn: () => listEsc({ data: {} }),
  });
  const projectsQuery = useQuery({ queryKey: ["projects"], queryFn: () => db.listProjects() });
  const teamQuery = useQuery({ queryKey: ["team"], queryFn: () => db.listEmployees() });
  const deptQuery = useQuery({ queryKey: ["departments"], queryFn: () => db.listDepartments() });
  const progress = useTaskProgress();
  const canSeeMoney = useCanSeeMoney();

  const projects = projectsQuery.data ?? [];
  const openIssues = (id: string) =>
    (escalationsQuery.data ?? []).filter((e) => e.project_id === id && e.status !== "closed")
      .length;
  const nameOf = (id: string | null) =>
    (teamQuery.data ?? []).find((t) => t.id === id)?.full_name || "Unassigned";
  const teamOf = (id: string | null) =>
    (deptQuery.data ?? []).find((d) => d.id === id)?.name || "Unassigned team";

  return (
    <AppShell>
      <PageHeader
        eyebrow="Delivery"
        title="Projects"
        subtitle={`${projects.length} project${projects.length === 1 ? "" : "s"}${
          canSeeMoney
            ? ` · book value ${inr(projects.reduce((s, p) => s + toNumber(p.total_amount ?? 0), 0))}`
            : ""
        }`}
      />

      <div className="mt-8 grid gap-3 md:grid-cols-2">
        {projectsQuery.isLoading && <p className="loading-state text-muted-foreground text-sm">Loading…</p>}
        {!projectsQuery.isLoading && projects.length === 0 && (
          <p className="text-muted-foreground text-sm">
            No projects yet. A project is created automatically once Finance confirms the
            payment.
          </p>
        )}
        {projects.map((p) => {
          const late = lateDaysOf(p.end_date, p.status);
          const issues = openIssues(p.id);
          const pr = progress.data?.[p.id];
          return (
            <Link
              key={p.id}
              to="/projects/$projectId"
              params={{ projectId: p.id }}
              className={`panel-interactive block p-5 ${
                issues > 0 || late > 0 ? "border-destructive/50 bg-destructive/5" : ""
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-section truncate">{p.name}</h2>
                  <p className="text-muted-foreground mt-1 truncate text-sm">
                    {(p.services ?? []).map((s) => s.name).join(", ") || "No services"}
                  </p>
                  <p className="text-muted-foreground mt-0.5 text-xs">
                    {teamOf(p.department_id)} · {nameOf(p.owner_id)}
                  </p>
                </div>
                <ChevronRight className="text-muted-foreground size-5 shrink-0" />
              </div>

              <div className="mt-4">
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-muted-foreground">
                    {pr ? `${pr.done}/${pr.total} tasks` : "No tasks yet"}
                  </span>
                  <span className="font-semibold">{pr?.percent ?? 0}% complete</span>
                </div>
                <Progress value={pr?.percent ?? 0} />
              </div>

              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                <span className="text-muted-foreground">
                  {p.end_date
                    ? `Due ${new Date(p.end_date).toLocaleDateString("en-IN")}`
                    : "Completion date not set"}
                </span>
                {late > 0 && (
                  <span className="bg-destructive text-destructive-foreground inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold">
                    <AlertTriangle className="size-3" /> {late} day{late === 1 ? "" : "s"} late
                  </span>
                )}
                {issues > 0 && (
                  <span className="bg-destructive/10 text-destructive inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold">
                    <AlertTriangle className="size-3" /> {issues} open issue
                    {issues === 1 ? "" : "s"}
                  </span>
                )}
                {canSeeMoney && (
                  <span className="text-foreground ml-auto font-medium">
                    {inr(toNumber(p.total_amount))}
                  </span>
                )}
              </div>
            </Link>
          );
        })}
      </div>
    </AppShell>
  );
}
