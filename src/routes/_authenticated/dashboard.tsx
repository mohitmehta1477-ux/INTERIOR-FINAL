import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { AlertCircle, ArrowUpRight, BriefcaseBusiness, CalendarDays, CheckCircle2, Clock3, IndianRupee, Target, UsersRound, WalletCards } from "lucide-react";

import { AppShell, useCurrentUser } from "@/components/crm/AppShell";
import { DashboardCharts, type DistributionPoint, type TrendPoint } from "@/components/crm/DashboardCharts";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/crm/db";
import { HostingerSalesDashboard } from "@/components/crm/HostingerSalesDashboard";
import { hostingerDashboardScreen, hostingerLanding } from "@/lib/crm/landing";
import { isHostingerBackend } from "@/lib/crm/backend";
import { listHostingerPayments } from "@/lib/crm/adapter.hostinger";
import { hostingerOps, useCrmFn } from "@/lib/crm/hostinger-ops";
import { HostingerFinanceDesk } from '@/components/crm/HostingerFinanceDesk';
import { inr as money, monthStart, netPay } from "@/lib/crm/hrms";
import { FINANCE_ROLES, HR_ROLES, isClosed, isConverted, statusLabel } from "@/lib/crm/types";
import { listEscalations } from "@/lib/escalations.functions";
import { listPaymentRequests } from "@/lib/finance.functions";
import { toNumber } from "@/lib/checked";
import { useMountTime } from "@/hooks/use-today";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [
    { title: "Work Dashboard — Interior Home Expert CRM" },
    { name: "description", content: "Your role-based work, reports, activity and priorities in one dashboard." },
    { property: "og:title", content: "Work Dashboard — Interior Home Expert CRM" },
    { property: "og:description", content: "Your role-based work, reports, activity and priorities in one dashboard." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: () => isHostingerBackend ? <HostingerDashboard /> : <DashboardPage />,
});

function HostingerDashboard() {
 const me = useCurrentUser();
 if (!me.data) return <AppShell><p className="loading-state text-muted-foreground">Loading your dashboard…</p></AppShell>;
 const screen = hostingerDashboardScreen(me.data.roles);
 if (screen === "work-dashboard") return <DashboardPage />;
 if (screen === "finance-desk") return <HostingerFinanceDesk />;
 if (screen === "sales-dashboard") return <HostingerSalesDashboard />;
 return <Navigate to={hostingerLanding(me.data.roles, me.data.socialMedia)} replace />;
}

type Metric = { label: string; value: string; hint: string; icon: typeof Target; tone: string };
type FeedItem = { id: string; title: string; meta: string; date: string };
type PaymentRow = { id: string; status: string; amount: number | string; customer_name: string; purpose: string; assigned_to: string | null; created_at: string; confirmed_at: string | null };
type EscalationRow = { id: string; title: string; status: string; created_at: string };
type WorkRoute = "/dashboard" | "/hrms" | "/payments" | "/projects" | "/followups" | "/escalations";

const today = () => new Date().toISOString().slice(0, 10);
const displayDate = (value: string) => new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

function Metrics({ items }: { items: Metric[] }) {
  return <div className="mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">{items.map((item, index) => <article key={item.label} className="dashboard-kpi group min-h-40 p-5 shadow-raised"><div className={`absolute inset-x-0 top-0 h-1 ${index === 0 ? "bg-primary" : index === 1 ? "bg-chart-4" : index === 2 ? "bg-chart-3" : "bg-accent"}`} /><div className="relative z-10 flex items-start justify-between gap-3"><div><p className="eyebrow">{item.label}</p><p className="numeral mt-5 text-3xl leading-none">{item.value}</p></div><span className={`grid size-11 place-items-center rounded-lg border border-current/10 ${item.tone}`}><item.icon className="size-5" /></span></div><p className="text-muted-foreground relative z-10 mt-4 text-xs">{item.hint}</p></article>)}</div>;
}

function WorkList({ title, hint, items, empty, to, action }: { title: string; hint: string; items: FeedItem[]; empty: string; to: WorkRoute; action: string }) {
  return <section className="panel overflow-hidden p-5 shadow-raised sm:p-6"><div className="flex items-start justify-between gap-3"><div><div className="mb-3 h-0.5 w-10 rounded-full bg-primary" /><h2 className="text-section">{title}</h2><p className="text-muted-foreground mt-1 text-xs">{hint}</p></div><Button asChild variant="ghost" size="icon"><Link to={to} aria-label={action}><ArrowUpRight className="size-4" /></Link></Button></div><div className="mt-5 max-h-80 space-y-1 overflow-y-auto pr-1">{items.length === 0 ? <p className="text-muted-foreground py-8 text-center text-sm">{empty}</p> : items.slice(0, 10).map((item) => <div key={item.id} className="border-border/60 flex items-center gap-3 border-b py-3.5 last:border-0"><span className="bg-primary/10 text-primary grid size-8 shrink-0 place-items-center rounded-md"><Clock3 className="size-3.5" /></span><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{item.title}</p><p className="text-muted-foreground mt-0.5 truncate text-xs">{item.meta}</p></div><time className="text-muted-foreground shrink-0 rounded bg-secondary/70 px-2 py-1 text-[11px]">{displayDate(item.date)}</time></div>)}</div></section>;
}

function DashboardPage() {
  const now = useMountTime();
  const me = useCurrentUser();
  const roles = me.data?.roles ?? [];
  const myId = me.data?.id ?? "";
  const superAdmin = me.data?.isSuperAdmin ?? false;
  const salesHead = superAdmin || roles.includes("sales_head");
  const salesExec = roles.includes("sales_executive");
  const finance = superAdmin || roles.some((role) => FINANCE_ROLES.includes(role));
  const financeLead = superAdmin || roles.includes("finance_head");
  const hr = !superAdmin && roles.some((role) => HR_ROLES.includes(role));
  const team = superAdmin || roles.includes("team_head") || roles.includes("team_member");
  const teamHead = superAdmin || roles.includes("team_head");
  const sales = salesHead || salesExec;
  const currentMonth = monthStart();
  const day = today();

  const leadsQ = useQuery({ queryKey: ["leads"], queryFn: () => db.listLeads(), enabled: sales || superAdmin, refetchInterval: 30000, refetchOnWindowFocus: 'always' });
  const quotesQ = useQuery({ queryKey: ["quotations"], queryFn: () => db.listQuotations(), enabled: sales || finance || superAdmin });
  const projectsQ = useQuery({ queryKey: ["projects"], queryFn: () => db.listProjects(), enabled: team || finance || superAdmin });
  const employeesQ = useQuery({ queryKey: ["employees"], queryFn: () => db.listEmployees(), enabled: hr || superAdmin || salesHead });
  const attendanceQ = useQuery({ queryKey: ["attendance", currentMonth], queryFn: () => db.listAttendance(currentMonth), enabled: hr || superAdmin });
  const leavesQ = useQuery({ queryKey: ["leaves"], queryFn: () => db.listLeaves(), enabled: hr || superAdmin });
  const salariesQ = useQuery({ queryKey: ["salary", currentMonth], queryFn: () => db.listSalarySlips(currentMonth), enabled: hr || superAdmin });
  const offersQ = useQuery({ queryKey: ["offers"], queryFn: () => db.listOffers(), enabled: hr || superAdmin });
  const loadPayments = useServerFn(listPaymentRequests);
  const paymentsQ = useQuery({ queryKey: [isHostingerBackend ? "hostinger-payments" : "payment-requests"], queryFn: async (): Promise<PaymentRow[]> => (isHostingerBackend ? await listHostingerPayments() : await loadPayments({})), enabled: finance || superAdmin });
  const loadEscalations = useCrmFn(listEscalations, hostingerOps.listEscalations);
  const escalationsQ = useQuery({ queryKey: ["dashboard-escalations"], queryFn: () => loadEscalations({ data: {} }), enabled: team || superAdmin });

  const allLeads = leadsQ.data ?? [];
  const leads = salesHead ? allLeads : allLeads.filter((lead) => lead.assigned_to === myId);
  const quotes = salesHead || finance ? (quotesQ.data ?? []) : (quotesQ.data ?? []).filter((quote) => quote.created_by === myId);
  const projects = teamHead || finance ? (projectsQ.data ?? []) : (projectsQ.data ?? []).filter((project) => project.owner_id === myId);
  const payments = paymentsQ.data ?? [];
  const escalations: EscalationRow[] = escalationsQ.data ?? [];
  const employees = employeesQ.data ?? [];
  const attendance = attendanceQ.data ?? [];
  const leaves = leavesQ.data ?? [];
  const salaries = salariesQ.data ?? [];
  const offers = offersQ.data ?? [];

  let metrics: Metric[] = [];
  let trend: TrendPoint[] = [];
  let trendTitle = "Work trend";
  const trendHint = "Last 6 months";
  let trendMode: "count" | "sum" = "count";
  let distribution: DistributionPoint[] = [];
  let distributionTitle = "Work status";
  let queue: FeedItem[] = [];
  let queueTitle = "Today’s priorities";
  let queueHint = "Items needing your attention";
  const queueEmpty = "Nothing pending right now.";
  let queueTo: WorkRoute = "/dashboard";
  let queueAction = "Open details";

  if (hr) {
    const onRoll = employees.filter((person) => person.is_active);
    const todayAttendance = attendance.filter((item) => item.work_date === day);
    const present = todayAttendance.filter((item) => item.status === "present" || item.status === "half_day").length;
    const pendingLeaves = leaves.filter((item) => item.status === "pending");
    const payroll = salaries.reduce((sum, slip) => sum + netPay(slip), 0);
    metrics = [
      { label: "On roll", value: String(onRoll.length), hint: `${employees.length - onRoll.length} inactive records`, icon: UsersRound, tone: "bg-primary/10 text-primary" },
      { label: "Present today", value: `${present}/${onRoll.length}`, hint: `${todayAttendance.filter((item) => item.status === "absent").length} absent today`, icon: CheckCircle2, tone: "bg-chart-3/20 text-foreground" },
      { label: "Pending leave", value: String(pendingLeaves.length), hint: "Awaiting HR decision", icon: CalendarDays, tone: "bg-chart-4/20 text-foreground" },
      { label: "Monthly payroll", value: money(payroll), hint: `${salaries.length} salary slips`, icon: WalletCards, tone: "bg-accent/15 text-accent" },
    ];
    trend = attendance.map((item) => ({ date: item.work_date }));
    trendTitle = "Attendance entries";
    distributionTitle = "Attendance mix";
    distribution = ["present", "absent", "half_day", "leave"].map((status) => ({ label: status.replace("_", " "), value: attendance.filter((item) => item.status === status).length }));
    queue = [...pendingLeaves.map((item) => ({ id: item.id, title: employees.find((person) => person.id === item.user_id)?.full_name || "Employee leave", meta: `${item.leave_type.replace("_", " ")} · ${item.start_date} to ${item.end_date}`, date: item.created_at })), ...offers.filter((offer) => offer.status === "draft" || offer.status === "sent").map((offer) => ({ id: offer.id, title: offer.candidate_name, meta: `${offer.designation_title || "New hire"} · ${offer.status}`, date: offer.created_at }))].toSorted((a, b) => b.date.localeCompare(a.date));
    queueTitle = "People actions"; queueHint = "Leave and hiring work"; queueTo = "/hrms"; queueAction = "Open HRMS";
  } else if (finance && !superAdmin) {
    const assigned = payments.filter((item) => item.status === "assigned" && (financeLead || item.assigned_to === myId));
    const pending = payments.filter((item) => item.status === "pending");
    const collected = payments.filter((item) => item.status === "confirmed" && (item.confirmed_at ?? "").slice(0, 7) === currentMonth.slice(0, 7));
    const outstanding = projects.reduce((sum, project) => sum + Math.max(0, toNumber(project.total_amount) - toNumber(project.advance_paid)), 0);
    metrics = [
      { label: financeLead ? "Awaiting assignment" : "Assigned to me", value: String(financeLead ? pending.length : assigned.length), hint: "Payment requests", icon: Clock3, tone: "bg-chart-4/20 text-foreground" },
      { label: "Under verification", value: String(assigned.length), hint: "Proofs to verify", icon: CheckCircle2, tone: "bg-primary/10 text-primary" },
      { label: "Collected this month", value: money(collected.reduce((sum, item) => sum + Number(item.amount), 0)), hint: `${collected.length} confirmed payments`, icon: IndianRupee, tone: "bg-chart-3/20 text-foreground" },
      { label: "Project outstanding", value: money(outstanding), hint: `${projects.length} visible projects`, icon: WalletCards, tone: "bg-accent/15 text-accent" },
    ];
    trend = payments.filter((item) => item.status === "confirmed").map((item) => ({ date: item.confirmed_at ?? item.created_at, value: Number(item.amount) }));
    trendTitle = "Collection trend"; trendMode = "sum"; distributionTitle = "Request status";
    distribution = ["pending", "assigned", "confirmed"].map((status) => ({ label: status, value: payments.filter((item) => item.status === status).length }));
    queue = (financeLead ? [...pending, ...assigned] : assigned).map((item) => ({ id: item.id, title: item.customer_name, meta: `${item.purpose} · ${money(Number(item.amount))}`, date: item.created_at }));
    queueTitle = "Verification queue"; queueHint = financeLead ? "Assign and verify payment requests" : "Requests assigned to you"; queueTo = "/payments"; queueAction = "Open finance desk";
  } else if (team && !superAdmin) {
    const active = projects.filter((project) => project.status === "in_progress");
    const dueSoon = projects.filter((project) => project.end_date && project.end_date >= day).toSorted((a, b) => (a.end_date ?? "").localeCompare(b.end_date ?? ""));
    const openIssues = escalations.filter((item) => item.status === "open");
    metrics = [
      { label: "Active projects", value: String(active.length), hint: teamHead ? "Across your team" : "Assigned to you", icon: BriefcaseBusiness, tone: "bg-primary/10 text-primary" },
      { label: "On hold", value: String(projects.filter((project) => project.status === "on_hold").length), hint: "Needs intervention", icon: Clock3, tone: "bg-chart-4/20 text-foreground" },
      { label: "Open escalations", value: String(openIssues.length), hint: "Customer issues pending", icon: AlertCircle, tone: "bg-destructive/10 text-destructive" },
      { label: "Order book", value: money(projects.reduce((sum, project) => sum + toNumber(project.total_amount), 0)), hint: `${projects.length} visible projects`, icon: IndianRupee, tone: "bg-accent/15 text-accent" },
    ];
    trend = projects.map((project) => ({ date: project.created_at })); trendTitle = "Project intake"; distributionTitle = "Project status";
    distribution = ["in_progress", "on_hold", "completed", "cancelled"].map((status) => ({ label: status.replace("_", " "), value: projects.filter((project) => project.status === status).length }));
    queue = [...openIssues.map((item) => ({ id: item.id, title: item.title, meta: "Open escalation", date: item.created_at })), ...dueSoon.map((project) => ({ id: project.id, title: project.name, meta: `Due ${project.end_date ?? "not set"}`, date: project.end_date ?? project.created_at }))];
    queueTitle = "Delivery priorities"; queueHint = "Escalations and upcoming deadlines"; queueTo = "/projects"; queueAction = "Open projects";
  } else {
    const open = leads.filter((lead) => !isClosed(lead.status));
    const followups = leads.filter((lead) => lead.next_follow_up && lead.next_follow_up.slice(0, 10) <= day && !isClosed(lead.status));
    const wonValue = quotes.filter((quote) => quote.status === "paid").reduce((sum, quote) => sum + toNumber(quote.total_amount), 0);
    metrics = [
      { label: salesHead || superAdmin ? "Team leads" : "My leads", value: String(leads.length), hint: `${open.length} active opportunities`, icon: UsersRound, tone: "bg-primary/10 text-primary" },
      { label: "Follow-ups due", value: String(followups.length), hint: "Today and overdue", icon: Clock3, tone: "bg-chart-4/20 text-foreground" },
      { label: "Converted", value: String(leads.filter((lead) => isConverted(lead.status)).length), hint: `${leads.length ? Math.round((leads.filter((lead) => isConverted(lead.status)).length / leads.length) * 100) : 0}% conversion`, icon: Target, tone: "bg-chart-3/20 text-foreground" },
      { label: "Confirmed value", value: money(wonValue), hint: `${quotes.filter((quote) => quote.status === "paid").length} paid quotations`, icon: IndianRupee, tone: "bg-accent/15 text-accent" },
    ];
    trend = leads.map((lead) => ({ date: lead.created_at })); trendTitle = "Lead intake"; distributionTitle = "Pipeline stage";
    distribution = (["follow_up", "interested", "qualified"] as const).map((status) => ({ label: statusLabel(status), value: leads.filter((lead) => lead.status === status).length }));
    queue = followups.toSorted((a, b) => (a.next_follow_up ?? "").localeCompare(b.next_follow_up ?? "")).map((lead) => ({ id: lead.id, title: lead.name, meta: `${statusLabel(lead.status)} · ${lead.city || "Location not added"}`, date: lead.next_follow_up ?? lead.created_at }));
    queueTitle = "Follow-ups needing action"; queueHint = salesHead || superAdmin ? "Team’s oldest follow-ups first" : "Your oldest follow-ups first"; queueTo = "/followups"; queueAction = "Open follow-ups";
  }

  const recent: FeedItem[] = [
    ...leads.map((lead) => ({ id: `lead-${lead.id}`, title: lead.name, meta: `Lead · ${statusLabel(lead.status)}`, date: lead.updated_at })),
    ...projects.map((project) => ({ id: `project-${project.id}`, title: project.name, meta: `Project · ${project.status.replace("_", " ")}`, date: project.created_at })),
    ...payments.map((item) => ({ id: `payment-${item.id}`, title: item.customer_name, meta: `Payment · ${item.status}`, date: item.confirmed_at ?? item.created_at })),
    ...offers.map((offer) => ({ id: `offer-${offer.id}`, title: offer.candidate_name, meta: `Offer · ${offer.status}`, date: offer.created_at })),
  ].toSorted((a, b) => b.date.localeCompare(a.date)).slice(0, 10);

  const loading = me.isLoading || leadsQ.isLoading || projectsQ.isLoading || paymentsQ.isLoading || employeesQ.isLoading;
  const errors = [leadsQ, quotesQ, projectsQ, employeesQ, attendanceQ, leavesQ, salariesQ, offersQ, paymentsQ, escalationsQ].filter((query) => query.isError);
  return <AppShell><div className="dashboard-blue mx-auto w-full max-w-[1500px]"><header className="dashboard-hero flex flex-col gap-5 p-6 shadow-raised sm:flex-row sm:items-end sm:justify-between sm:p-8"><h1 className="text-display text-primary-foreground">Good {now.getHours() < 12 ? "morning" : now.getHours() < 17 ? "afternoon" : "evening"}, {me.data?.profile?.full_name?.split(" ")[0] || "there"}</h1><div className="flex items-center gap-3 rounded-lg border border-primary-foreground/15 bg-primary-foreground/10 px-4 py-3"><span className="grid size-9 place-items-center rounded-md bg-primary-foreground/15"><CalendarDays className="size-4 text-primary-foreground" /></span><div><p className="text-xs font-semibold text-primary-foreground">{now.toLocaleDateString("en-IN", { weekday: "long" })}</p><p className="text-xs text-primary-foreground/70">{now.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</p></div></div></header>{errors.length > 0 ? <p role="alert" className="mt-6 text-destructive">Some dashboard data could not be loaded. Refresh the page to try again.</p> : null}{loading ? <div className="mt-6 grid animate-pulse gap-5 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }).map((_, index) => <div key={index} className="bg-muted h-40 rounded-lg" />)}</div> : <Metrics items={metrics} />}<DashboardCharts trend={trend} trendTitle={trendTitle} trendHint={trendHint} trendMode={trendMode} distribution={distribution} distributionTitle={distributionTitle} /><div className="mt-6 grid gap-5 xl:grid-cols-[1.35fr_1fr]"><WorkList title={queueTitle} hint={queueHint} items={queue} empty={queueEmpty} to={queueTo} action={queueAction} /><WorkList title="Recent activity" hint="Latest visible updates across your work" items={recent} empty="No activity yet." to={queueTo} action="Open work" /></div>{superAdmin ? <div className="mt-6 grid gap-5 lg:grid-cols-3"><WorkList title="Sales attention" hint="Overdue follow-ups" items={leads.filter((lead) => lead.next_follow_up && lead.next_follow_up.slice(0, 10) <= day && !isClosed(lead.status)).map((lead) => ({ id: lead.id, title: lead.name, meta: statusLabel(lead.status), date: lead.next_follow_up ?? lead.created_at }))} empty="Sales queue is clear." to="/followups" action="Open follow-ups" /><WorkList title="Finance attention" hint="Unconfirmed requests" items={payments.filter((item) => item.status !== "confirmed").map((item) => ({ id: item.id, title: item.customer_name, meta: `${money(Number(item.amount))} · ${item.status}`, date: item.created_at }))} empty="Finance queue is clear." to="/payments" action="Open finance" /><WorkList title="Project attention" hint="Open escalations" items={escalations.filter((item) => item.status === "open").map((item) => ({ id: item.id, title: item.title, meta: "Open escalation", date: item.created_at }))} empty="No open escalations." to="/escalations" action="Open escalations" /></div> : null}</div></AppShell>;
}
