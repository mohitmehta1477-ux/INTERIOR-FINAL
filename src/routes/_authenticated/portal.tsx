import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  Briefcase,
  Camera,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  PackageCheck,
  Users,
  Wallet,
} from "lucide-react";
import { useState } from "react";

import { getPortalExtras } from "@/lib/portal.functions";
import { listHandovers } from "@/lib/handover.functions";
import { LOGO_URL } from "@/lib/brand";
import { PaymentSchedule } from "@/components/crm/PaymentSchedule";
import { ProjectDates } from "@/components/crm/ProjectDates";
import { ProjectHandover } from "@/components/crm/ProjectHandover";
import { EscalationsPanel } from "@/components/crm/EscalationsPanel";
import { ProjectNotifyToggle } from "@/components/crm/ProjectNotifyToggle";
import { ProjectTimeline } from "@/components/crm/ProjectTimeline";
import { VisitReports } from "@/components/crm/VisitReports";
import { PaymentActivityTimeline } from "@/components/crm/PaymentActivityTimeline";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/crm/db";
import { isHostingerBackend } from '@/lib/crm/backend';
import { HostingerCustomerPortal } from '@/components/crm/HostingerCustomerPortal';
import { toNumber, toText } from "@/lib/checked";
import { useToday } from "@/hooks/use-today";
import { type ProjectRecord } from "@/lib/crm/types";

export const Route = createFileRoute("/_authenticated/portal")({
  head: () => ({
    meta: [
      { title: "My project — Interior Home Expert" },
      { name: "description", content: "Customer portal: track your interior project, team, payments and quotations." },
      { property: "og:title", content: "My project — Interior Home Expert" },
      { property: "og:description", content: "Customer portal: track your interior project, team, payments and quotations." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => isHostingerBackend ? <HostingerCustomerPortal/> : <PortalPage/>,
});

const inr = (n: number) =>
  "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n || 0);

type Tab = "overview" | "handover" | "team" | "payments" | "quotations" | "updates" | "help";
const TABS: { id: Tab; label: string; icon: typeof Users }[] = [
  { id: "overview", label: "Dashboard", icon: LayoutDashboard },
  { id: "handover", label: "Handover", icon: PackageCheck },
  { id: "team", label: "My team", icon: Users },
  { id: "payments", label: "Payments", icon: Wallet },
  { id: "quotations", label: "Quotation", icon: FileText },
  { id: "updates", label: "Site updates", icon: Camera },
  { id: "help", label: "Raise an issue", icon: AlertTriangle },
];

function PortalPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>("overview");
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const me = useQuery({ queryKey: ["me"], queryFn: () => db.getCurrentUser() });
  const projectsQuery = useQuery({ queryKey: ["projects"], queryFn: () => db.listProjects(), refetchInterval: 60000 });
  const projects = (projectsQuery.data ?? []).filter((p) => p.customer_user_id === me.data?.id);
  const p = projects.find((x) => x.id === pick) ?? projects[0];
  const handoverProjectId = p?.parent_project_id ?? p?.id;
  const listH = useServerFn(listHandovers);
  const handovers = useQuery({
    queryKey: ["handovers", handoverProjectId],
    queryFn: () => {
      if (!handoverProjectId) return Promise.resolve([]);
      return listH({ data: { projectId: handoverProjectId } });
    },
    enabled: !!handoverProjectId,
    refetchInterval: 60000,
  });
  const pendingHandover = (handovers.data ?? []).filter((h) => h.status === "pending").length;
  const finalHandovers = useQuery({
    queryKey: ["handovers", p?.id],
    queryFn: () => p ? listH({ data: { projectId: p.id } }) : Promise.resolve([]),
    enabled: !!p?.parent_project_id,
    refetchInterval: 60000,
  });
  const pendingFinal = (finalHandovers.data ?? []).filter((h) => h.status === "pending").length;

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await db.signOut();
    void navigate({ to: "/", replace: true });
  }

  const sidebar = (
    <div className="flex h-full flex-col gap-4 px-4 py-5">
      <img src={LOGO_URL} alt="Interior Home Expert" className="h-10 w-auto max-w-[190px] object-contain px-2" />
      <nav className="flex flex-1 flex-col gap-0.5">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => { setTab(t.id); setOpen(false); }}
            className={`nav-item group text-left ${tab === t.id ? "nav-item-active" : ""}`}
          >
            <t.icon className="size-[1.05rem] shrink-0 opacity-70" />
            <span className="flex-1">{t.label}</span>
            {t.id === "handover" && pendingHandover + pendingFinal > 0 && (
              <span className="bg-destructive text-destructive-foreground rounded-full px-1.5 text-xs font-semibold">{pendingHandover + pendingFinal}</span>
            )}
          </button>
        ))}
      </nav>
      <div className="hairline border-t pt-3">
        <p className="truncate px-1 text-sm font-semibold">{me.data?.profile?.full_name || "Customer"}</p>
        <Button variant="ghost" size="sm" className="mt-2 w-full justify-start text-destructive hover:text-destructive" onClick={signOut}>
          <LogOut className="size-4" /> Sign out
        </Button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen md:flex">
      <aside className="bg-sidebar/80 hairline sticky top-0 hidden h-screen w-[15rem] shrink-0 border-r md:block">{sidebar}</aside>
      <header className="bg-card hairline sticky top-0 z-30 flex items-center justify-between border-b px-4 py-3 md:hidden">
        <img src={LOGO_URL} alt="Interior Home Expert" className="h-8 w-auto max-w-[160px] object-contain" />
        <Button variant="ghost" size="icon" aria-label="Menu" onClick={() => setOpen((v) => !v)}><Menu className="size-5" /></Button>
      </header>
      {open && (
        <>
          <button aria-label="Close menu" className="bg-foreground/30 fixed inset-0 z-40 md:hidden" onClick={() => setOpen(false)} />
          <aside className="bg-sidebar hairline fixed inset-y-0 left-0 z-50 w-[15rem] border-r md:hidden">{sidebar}</aside>
        </>
      )}

      <main className="w-full max-w-5xl px-4 py-6 sm:px-8 sm:py-10">
        {projectsQuery.isLoading ? (
          <p className="loading-state text-muted-foreground text-sm">Loading…</p>
        ) : !p ? (
          <div className="panel p-8 text-center">
            <Briefcase className="text-muted-foreground mx-auto size-8" />
            <h1 className="mt-3 text-xl font-semibold">No project yet</h1>
            <p className="text-muted-foreground mt-1 text-sm">Once your advance payment is confirmed, your project will appear here.</p>
          </div>
        ) : (
          <>
            <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-muted-foreground text-xs uppercase tracking-wide">My project</p>
                <h1 className="text-2xl font-semibold">{p.name}</h1>
              </div>
            </div>
            {projects.length > 1 && (
              <nav aria-label="Your projects" className="mb-6 flex flex-wrap gap-2 border-b border-border pb-4">
                {projects.map((x) => (
                  <Button key={x.id} variant={p.id === x.id ? "default" : "outline"}
                    aria-pressed={p.id === x.id} onClick={() => setPick(x.id)}
                    className="h-auto min-h-10 max-w-full whitespace-normal text-left">
                    <Briefcase className="size-4 shrink-0" /> {x.name}
                  </Button>
                ))}
              </nav>
            )}
            {pendingHandover + pendingFinal > 0 && tab !== "handover" && (
              <button onClick={() => setTab("handover")} className="border-destructive/50 bg-destructive/10 text-destructive mb-5 flex w-full items-center justify-between gap-3 rounded-lg border p-4 text-left text-sm font-semibold">
                <span className="flex items-center gap-2"><PackageCheck className="size-5" /> Your project handover is waiting for your approval.</span>
                <span className="underline">Review now</span>
              </button>
            )}
            <PortalBody tab={tab} p={p} executionStarted={!!p.parent_project_id || projects.some((x) => x.parent_project_id === p.id)} />
          </>
        )}
      </main>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="panel p-4">
      <p className="text-muted-foreground text-xs">{label}</p>
      <p className={`mt-1 text-xl font-semibold ${tone ?? ""}`}>{value}</p>
    </div>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="panel p-5 sm:p-6">
      <h2 className="mb-3 text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function PortalBody({ tab, p, executionStarted }: { tab: Tab; p: ProjectRecord; executionStarted: boolean }) {
  const today = useToday();
  const load = useServerFn(getPortalExtras);
  const extras = useQuery({ queryKey: ["portal-extras", p.id], queryFn: () => load({ data: { projectId: p.id } }), refetchInterval: 60000 });
  const quotations = extras.data?.quotations ?? [];
  const team = extras.data?.team ?? [];
  const total = toNumber(p.total_amount);
  const paid = toNumber(p.advance_paid);
  const status = toText(p.status).replace(/_/g, " ");

  const teamList = team.length === 0 ? (
    <p className="text-muted-foreground text-sm">Your team will be assigned shortly.</p>
  ) : (
    <ul className="grid gap-3 sm:grid-cols-2">
      {team.map((t, i) => (
        <li key={i} className="hairline flex items-center gap-3 rounded-lg border p-3">
          <span className="bg-secondary flex size-10 items-center justify-center rounded-full font-semibold">{t.name.charAt(0).toUpperCase()}</span>
          <span className="min-w-0">
            <span className="block truncate font-medium">{t.name}</span>
            <span className="text-muted-foreground block text-xs">{t.role}{t.phone ? ` · ${t.phone}` : ""}</span>
          </span>
        </li>
      ))}
    </ul>
  );

  if (tab === "overview")
    return (
      <div className="space-y-5">
        {(() => {
          const done = ["completed", "closed", "cancelled"].includes(toText(p.status ?? ""));
          if (!p.end_date || done || p.end_date >= today) return null;
          const days = Math.round((Date.parse(today) - Date.parse(p.end_date)) / 86400000);
          return (
            <div className="border-destructive/50 bg-destructive/10 text-destructive rounded-lg border p-4 text-sm font-semibold">
              Your project is {days} day{days === 1 ? "" : "s"} past the planned completion date ({new Date(p.end_date).toLocaleDateString("en-IN")}).
            </div>
          );
        })()}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Status" value={status.charAt(0).toUpperCase() + status.slice(1)} />
          <Stat label="Project value" value={inr(total)} />
          <Stat label="Paid" value={inr(paid)} tone="text-success" />
          <Stat label="Balance" value={inr(Math.max(0, total - paid))} />
        </div>
        <Card title="Services">
          <ul className="space-y-1.5 text-sm">
            {(p.services ?? []).map((s, i: number) => (
              <li key={i} className="flex justify-between"><span>{s.name}</span><span>{inr(toNumber(s.amount))}</span></li>
            ))}
          </ul>
          <ProjectDates projectId={p.id} startDate={p.start_date ?? null} endDate={p.end_date ?? null} canManage={false} isCustomer />
        </Card>
        <Card title="Who is working on your project">{teamList}</Card>
        <Card title="Recent progress"><ProjectTimeline projectId={p.id} customerView /></Card>
      </div>
    );
  if (tab === "handover") return <div className="space-y-5">
    {p.parent_project_id && <Card title="Final execution handover"><ProjectHandover projectId={p.id} isCustomer isFinal /></Card>}
    <Card title="Design handover"><ProjectHandover projectId={p.parent_project_id ?? p.id} isCustomer executionStarted={executionStarted} /></Card>
  </div>;
  if (tab === "team") return <Card title="Your project team">{teamList}</Card>;
  if (tab === "payments")
    return (
      <div className="space-y-5">
        <Card title="Payment schedule"><PaymentSchedule projectId={p.id} totalAmount={total} advancePaid={paid} canManage={false} /></Card>
        <Card title="Payment activity"><PaymentActivityTimeline projectId={p.id} customerView totalAmount={total} /></Card>
      </div>
    );
  if (tab === "quotations")
    return (
      <Card title="Your quotation">
        {extras.isError ? <p className="text-destructive text-sm">Your quotations could not be loaded. Please try again.</p> : extras.isLoading ? <p className="loading-state text-muted-foreground text-sm">Loading…</p> : quotations.length === 0 ? (
          <p className="text-muted-foreground text-sm">No quotation shared yet.</p>
        ) : (
          <ul className="space-y-2">
            {quotations.map((q) => (
              <li key={q.id} className="hairline flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                <span><span className="font-medium">{q.quote_number}</span><span className="text-muted-foreground"> · {q.status} · {new Date(q.created_at).toLocaleDateString("en-IN")}</span></span>
                <span className="flex items-center gap-3">
                  <span className="font-semibold">{inr(toNumber(q.total_amount))}</span>
                  <Button variant="outline" size="sm" asChild><a href={`/q/${q.public_token}`} target="_blank" rel="noreferrer">View</a></Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    );
  if (tab === "updates")
    return (
      <div className="space-y-5">
        <Card title="Site visit reports"><VisitReports projectId={p.id} canManage={false} /></Card>
        <Card title="Project timeline"><ProjectTimeline projectId={p.id} customerView /></Card>
      </div>
    );
  return (
    <div className="space-y-5">
      <Card title="Raise an issue"><EscalationsPanel projectId={p.id} mode="customer" /></Card>
      <Card title="Email updates"><ProjectNotifyToggle projectId={p.id} notify={p.notify_customer ?? true} /></Card>
    </div>
  );
}
