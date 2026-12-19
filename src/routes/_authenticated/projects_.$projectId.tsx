import { isHostingerBackend } from '@/lib/crm/backend';
import { HostingerProjectDetail } from '@/components/crm/HostingerProjects';
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, ArrowLeft, CalendarClock, CheckCircle2, ListChecks } from "lucide-react";

import { AppShell } from "@/components/crm/AppShell";
import { EscalationsPanel } from "@/components/crm/EscalationsPanel";
import { PaymentActivityTimeline } from "@/components/crm/PaymentActivityTimeline";
import { PaymentSchedule } from "@/components/crm/PaymentSchedule";
import { ProjectAssign } from "@/components/crm/ProjectAssign";
import { ProjectDates } from "@/components/crm/ProjectDates";
import { ProjectMembers } from "@/components/crm/ProjectMembers";
import { ProjectHandover } from "@/components/crm/ProjectHandover";
import { ProjectQuotations } from "@/components/crm/ProjectQuotations";
import { ProjectVendorBids } from "@/components/crm/ProjectVendorBids";
import { ProjectTasks } from "@/components/crm/ProjectTasks";
import { ProjectTimeline } from "@/components/crm/ProjectTimeline";
import { VisitReports } from "@/components/crm/VisitReports";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { listEscalations } from "@/lib/escalations.functions";
import { db } from "@/lib/crm/db";
import { lateDaysOf, useCanSeeMoney, useTaskProgress } from "@/lib/crm/project-progress";
import { inr } from "@/lib/crm/money";
import { toNumber } from "@/lib/checked";
import { useToday } from "@/hooks/use-today";

export const Route = createFileRoute("/_authenticated/projects_/$projectId")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Project dashboard — Interior Home Expert CRM" },
      { name: "description", content: "Progress, tasks, team, payments and issues of one project." },
      { property: "og:title", content: "Project dashboard — Interior Home Expert CRM" },
      {
        property: "og:description",
        content: "Progress, tasks, team, payments and issues of one project.",
      },
    ],
  }),
  component: () => isHostingerBackend ? <HostingerDetailRoute /> : <ProjectDashboard />,
});

function HostingerDetailRoute() {
  const { projectId } = Route.useParams();
  return <HostingerProjectDetail projectId={projectId} />;
}

function Stat({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: typeof ListChecks;
  label: string;
  value: string;
  tone?: "danger" | undefined;
}) {
  return (
    <div
      className={`border-border bg-card rounded-lg border p-4 ${
        tone === "danger" ? "border-destructive/50 bg-destructive/5" : ""
      }`}
    >
      <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
        <Icon className="size-3.5" /> {label}
      </p>
      <p className={`mt-1.5 text-lg font-semibold ${tone === "danger" ? "text-destructive" : ""}`}>
        {value}
      </p>
    </div>
  );
}

function ProjectDashboard() {
  const { projectId } = Route.useParams();
  const projectsQuery = useQuery({ queryKey: ["projects"], queryFn: () => db.listProjects() });
  const teamQuery = useQuery({ queryKey: ["team"], queryFn: () => db.listEmployees() });
  const deptQuery = useQuery({ queryKey: ["departments"], queryFn: () => db.listDepartments() });
  const listEsc = useServerFn(listEscalations);
  const escalationsQuery = useQuery({
    queryKey: ["escalations"],
    queryFn: () => listEsc({ data: {} }),
  });
  const progress = useTaskProgress();
  const canSeeMoney = useCanSeeMoney();
  const today = useToday();

  const p = (projectsQuery.data ?? []).find((x) => x.id === projectId);

  if (projectsQuery.isLoading) {
    return (
      <AppShell>
        <p className="loading-state text-muted-foreground text-sm">Loading…</p>
      </AppShell>
    );
  }
  if (!p) {
    return (
      <AppShell>
        <Link to="/projects" className="text-primary inline-flex items-center gap-1 text-sm">
          <ArrowLeft className="size-4" /> All projects
        </Link>
        <p className="text-muted-foreground mt-6 text-sm">
          This project was not found or you don't have access to it.
        </p>
      </AppShell>
    );
  }

  const pr = progress.data?.[p.id];
  const percent = pr?.percent ?? 0;
  const late = lateDaysOf(p.end_date, p.status);
  const issues = (escalationsQuery.data ?? []).filter(
    (e) => e.project_id === p.id && e.status !== "closed",
  ).length;
  const daysLeft =
    p.end_date && !late ? Math.round((Date.parse(p.end_date) - Date.parse(today)) / 86400000) : 0;
  const ownerName =
    (teamQuery.data ?? []).find((t) => t.id === p.owner_id)?.full_name || "Unassigned";
  const teamName =
    (deptQuery.data ?? []).find((d) => d.id === p.department_id)?.name || "Unassigned team";

  return (
    <AppShell>
      <Link to="/projects" className="text-primary inline-flex items-center gap-1 text-sm">
        <ArrowLeft className="size-4" /> All projects
      </Link>

      <header className="mt-3">
        <h1 className="text-2xl font-semibold">{p.name}</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          {(p.services ?? []).map((s) => s.name).join(", ") || "No services"} · {teamName} ·{" "}
          {ownerName}
        </p>
      </header>
      {p.parent_project_id && !p.owner_id && <div className="border-warning/50 bg-warning/10 mt-4 rounded-lg border p-4 text-sm">
        <p className="font-medium">Awaiting Construction Head</p>
        <p className="text-muted-foreground mt-1">Execution payment confirmed. Team assignment is pending.</p>
        <Button variant="outline" size="sm" className="mt-2" asChild><Link to="/settings">Team settings</Link></Button>
      </div>}

      <section className="border-border bg-card mt-5 rounded-lg border p-5">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="eyebrow">Overall progress</p>
            <p className="mt-1 text-3xl font-semibold">{percent}%</p>
          </div>
          <p className="text-muted-foreground text-sm">
            {pr ? `${pr.done} of ${pr.total} tasks done` : "No tasks yet"}
          </p>
        </div>
        <Progress value={percent} className="mt-3 h-3" />
      </section>

      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat icon={ListChecks} label="Tasks" value={pr ? `${pr.done}/${pr.total}` : "0"} />
        <Stat
          icon={CalendarClock}
          label="Completion date"
          value={p.end_date ? new Date(p.end_date).toLocaleDateString("en-IN") : "Not set"}
        />
        <Stat
          icon={late ? AlertTriangle : CheckCircle2}
          label={late ? "Delay" : "Days left"}
          value={late ? `${late} days late` : p.end_date ? `${daysLeft} days` : "—"}
          tone={late ? "danger" : undefined}
        />
        <Stat
          icon={AlertTriangle}
          label="Open issues"
          value={String(issues)}
          tone={issues ? "danger" : undefined}
        />
      </div>
      {canSeeMoney && (
        <p className="text-muted-foreground mt-3 text-sm">
          Project value <span className="text-foreground font-medium">{inr(toNumber(p.total_amount))}</span>{" "}
          · advance paid {inr(toNumber(p.advance_paid))}
        </p>
      )}

      <Tabs defaultValue="overview" className="mt-6">
        <TabsList className="flex h-auto w-full flex-wrap justify-start">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="tasks">Tasks</TabsTrigger>
          <TabsTrigger value="team">Team</TabsTrigger>
          {p.parent_project_id && <TabsTrigger value="vendors">Vendors</TabsTrigger>}
          <TabsTrigger value="payments">Payments</TabsTrigger>
          <TabsTrigger value="issues">Issues{issues ? ` (${issues})` : ""}</TabsTrigger>
          <TabsTrigger value="visits">Site visits</TabsTrigger>
          <TabsTrigger value="handover">Handover</TabsTrigger>
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <ProjectDates
            projectId={p.id}
            startDate={p.start_date ?? null}
            endDate={p.end_date ?? null}
            isExecution={Boolean(p.parent_project_id)}
            canManage
          />
          <ProjectQuotations projectId={p.id} projectName={p.name} />
        </TabsContent>
        <TabsContent value="tasks">
          <ProjectTasks
            projectId={p.id}
            projectStart={p.start_date ?? null}
            projectEnd={p.end_date ?? null}
          />
        </TabsContent>
        {p.parent_project_id && <TabsContent value="vendors"><ProjectVendorBids projectId={p.id} /></TabsContent>}
        <TabsContent value="team">
          <ProjectAssign
            projectId={p.id}
            departmentId={p.department_id}
            ownerId={p.owner_id}
            canManage
          />
          <ProjectMembers projectId={p.id} canManage />
        </TabsContent>
        <TabsContent value="payments">
          <PaymentSchedule
            projectId={p.id}
            totalAmount={toNumber(p.total_amount)}
            advancePaid={toNumber(p.advance_paid)}
            canManage={canSeeMoney}
            hideAmounts={!canSeeMoney}
          />
          {canSeeMoney && (
            <PaymentActivityTimeline projectId={p.id} totalAmount={toNumber(p.total_amount)} />
          )}
        </TabsContent>
        <TabsContent value="issues">
          <EscalationsPanel projectId={p.id} mode="team" />
        </TabsContent>
        <TabsContent value="visits">
          <VisitReports projectId={p.id} canManage />
        </TabsContent>
        <TabsContent value="handover">
          <ProjectHandover projectId={p.id} projectName={p.name} canManage isFinal={!!p.parent_project_id} />
        </TabsContent>
        <TabsContent value="timeline">
          <ProjectTimeline projectId={p.id} hideMoney={!canSeeMoney} />
        </TabsContent>
      </Tabs>
    </AppShell>
  );
}
