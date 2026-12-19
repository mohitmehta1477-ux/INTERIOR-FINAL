import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Download, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { ActivityDialog } from "@/components/crm/ActivityDialog";
import { AppShell, useCurrentUser } from "@/components/crm/AppShell";
import { LeadDialog } from "@/components/crm/LeadDialog";
import { HostingerLeadDesk } from "@/components/crm/HostingerLeadDesk";
import { isHostingerBackend } from "@/lib/crm/backend";
import { QuotationHistoryDialog, type QuotationHistoryTarget } from "@/components/crm/QuotationHistoryDialog";
import { QuotationDialog, type QuotationFormValues, type ReviseSource } from "@/components/crm/QuotationDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { db } from "@/lib/crm/db";
import { staleLevel, type StaleLevel } from "@/lib/crm/staleness";
import { runStaleLeadAlerts } from "@/lib/stale-leads.functions";
import { notifyEvent } from "@/lib/notify.functions";
import { sendLeadClosureEmail } from "@/lib/lead-closure.functions";
import { downloadCsv } from "@/lib/export-csv";
import { getQuotationSettings } from "@/lib/company-settings.functions";
import { logFollowUp } from "@/lib/followups.functions";
import { createQuotation, listLeadQuotations, sendQuotationVersion } from "@/lib/quotations.functions";
import { isClosed, isConverted, LEAD_STATUSES, statusLabel, toStage, type ActivityInput, type Lead, type LeadInput, type LeadStatus } from "@/lib/crm/types";
import { isFilledString } from "@/lib/checked";
import { LeadCard } from "@/components/crm/leads/LeadCard";
import { MarkDeadDialog } from "@/components/crm/leads/MarkDeadDialog";
import { inr } from "@/lib/crm/money";
export const Route = createFileRoute("/_authenticated/leads")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Lead desk — Interior Home Expert CRM" },
      {
        name: "description",
        content: "Track every interior design enquiry, follow-up and closure.",
      },
      { property: "og:title", content: "Lead desk — Interior Home Expert CRM" },
      {
        property: "og:description",
        content: "Track every interior design enquiry, follow-up and closure.",
      },
    ],
  }),
  component: () => isHostingerBackend ? <HostingerLeadDesk /> : <LeadsPage />,
});


function LeadsPage() {
  const qc = useQueryClient();
  const me = useCurrentUser();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<LeadStatus | "all" | "new_only">("all");
  const [owner, setOwner] = useState<string>("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Lead | null>(null);
  const [activityFor, setActivityFor] = useState<Lead | null>(null);
  const [openTimeline, setOpenTimeline] = useState<string | null>(null);
  const [quoteFor, setQuoteFor] = useState<Lead | null>(null);
  const [reviseSource, setReviseSource] = useState<ReviseSource | null>(null);
  const [historyFor, setHistoryFor] = useState<QuotationHistoryTarget | null>(null);
  const [deadFor, setDeadFor] = useState<Lead | null>(null);
  const [deadReason, setDeadReason] = useState("");

  const leadsQuery = useQuery({ queryKey: ["leads"], queryFn: () => db.listLeads() });
  const teamQuery = useQuery({ queryKey: ["team"], queryFn: () => db.listEmployees() });
  const activityQuery = useQuery({
    queryKey: ["activities"],
    queryFn: () => db.listActivities(),
  });
  const fetchLeadQuotations = useServerFn(listLeadQuotations);
  const quoteVersionsQuery = useQuery({
    queryKey: ["lead-quotations", openTimeline],
    queryFn: () => fetchLeadQuotations({ data: { leadId: openTimeline ?? "" } }),
    enabled: openTimeline !== null,
  });
  const fetchQuotationSettings = useServerFn(getQuotationSettings);
  const settingsQuery = useQuery({
    queryKey: ["quotation-settings"],
    queryFn: () => fetchQuotationSettings({ data: undefined }),
  });
  const leadAuditQuery = useQuery({
    queryKey: ["audit", "lead", openTimeline],
    queryFn: () => db.listAudit(200, openTimeline ?? ""),
    enabled: openTimeline !== null,
  });

  const team = teamQuery.data ?? [];
  const nameOf = (id: string | null) =>
    team.find((t) => t.id === id)?.full_name || "Unassigned";
  const actorOf = (id: string | null) => {
    const t = team.find((x) => x.id === id);
    if (!t) return { name: "System", email: null as string | null };
    return { name: t.full_name || "Unnamed", email: t.email };
  };

  const sendNotification = useServerFn(notifyEvent);
  const runAlerts = useServerFn(runStaleLeadAlerts);
  const sendClosureEmail = useServerFn(sendLeadClosureEmail);

  // One idle-lead sweep per visit: yellow reminders at 1 day, red alerts to the
  // head at 2 days. The server skips anything already alerted today.
  useEffect(() => {
    void runAlerts({ data: undefined })
      .then(() => qc.invalidateQueries({ queryKey: ["notifications"] }))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveMutation = useMutation({
    mutationFn: async (values: LeadInput) =>
      editing ? db.updateLead(editing.id, values) : db.createLead(values),
    onSuccess: (_res, values) => {
      void qc.invalidateQueries({ queryKey: ["leads"] });
      void qc.invalidateQueries({ queryKey: ["audit"] });
      // Assignment mail: the executive and their head both hear about it.
      const changed = !editing || editing.assigned_to !== values.assigned_to;
      if (values.assigned_to && changed) {
        const owner = team.find((t) => t.id === values.assigned_to);
        const userIds = [values.assigned_to, owner?.manager_id].filter(isFilledString);
        void sendNotification({
          data: {
            title: `Lead assigned: ${values.name}`,
            lines: [
              `${values.name} has been assigned to ${owner?.full_name || "an executive"}.`,
              [values.phone, values.city, values.project_type]
                .filter(Boolean)
                .join(" · ") || "Open the lead desk for details.",
              "Please log the first call and set a follow-up date today — idle leads are highlighted after one day.",
            ],
            userIds,
            idempotencyKey: `lead-assign-${values.assigned_to}-${values.name}-${new Date().toISOString().slice(0, 10)}`,
          },
        }).catch(() => {});
      }
      setDialogOpen(false);
      toast.success(editing ? "Lead updated" : "Lead added");
    },
    onError: (e: Error) => toast.error(e.message),
  });


  const deadMutation = useMutation({
    mutationFn: ({
      id,
      notes,
      reason,
    }: {
      id: string;
      notes: string | null;
      reason: string;
    }) =>
      db.updateLead(id, {
        status: "lost",
        notes: [notes?.trim(), `Marked dead — reason: ${reason.trim()}`]
          .filter(Boolean)
          .join("\n\n"),
      }),
    onSuccess: (_d, vars) => {
      void sendClosureEmail({ data: { leadId: vars.id } }).catch(() => undefined);
      void qc.invalidateQueries({ queryKey: ["leads"] });
      void qc.invalidateQueries({ queryKey: ["audit"] });
      toast.success("Lead marked dead");
      setDeadFor(null);
      setDeadReason("");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => db.deleteLead(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["leads"] });
      void qc.invalidateQueries({ queryKey: ["audit"] });
      toast.success("Lead deleted");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const saveFollowUp = useServerFn(logFollowUp);
  const activityMutation = useMutation({
    mutationFn: ({
      values,
      nextFollowUp,
      notifyClient,
    }: {
      values: ActivityInput;
      nextFollowUp: string | null;
      notifyClient: boolean;
    }) =>
      saveFollowUp({
        data: {
          leadId: values.lead_id,
          activityType: values.activity_type,
          outcome: values.outcome ?? null,
          notes: values.notes ?? null,
          durationMinutes: values.duration_minutes ?? null,
          nextFollowUp,
          notifyClient,
        },
      }),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["activities"] });
      void qc.invalidateQueries({ queryKey: ["leads"] });
      void qc.invalidateQueries({ queryKey: ["audit"] });
      setActivityFor(null);
      toast.success(
        res.emailed ? "Activity logged · client emailed" : "Activity logged",
      );
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const sendQuotation = useServerFn(createQuotation);
  const quotationMutation = useMutation({
    mutationFn: (input: QuotationFormValues & { leadId: string }) =>
      sendQuotation({ data: input }),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["leads"] });
      void qc.invalidateQueries({ queryKey: ["quotations"] });
      void qc.invalidateQueries({ queryKey: ["lead-quotations"] });
      void qc.invalidateQueries({ queryKey: ["audit"] });
      setQuoteFor(null);
      setReviseSource(null);
      toast.success(
        "heldForDiscount" in res && res.heldForDiscount
          ? `Quotation ${res.quoteNumber} is held for the head's discount approval and will be sent automatically after approval.`
          : "heldForGst" in res && res.heldForGst
          ? `Quotation ${res.quoteNumber} is held for the manager's GST removal approval and will be sent automatically after approval.`
          : res.emailed
          ? `Quotation ${res.quoteNumber} emailed to the customer`
          : `Quotation ${res.quoteNumber} ready — share this link: ${res.link}`,
      );
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const sendVersion = useServerFn(sendQuotationVersion);
  const sendVersionMutation = useMutation({
    mutationFn: (quotationId: string) => sendVersion({ data: { quotationId } }),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["lead-quotations"] });
      void qc.invalidateQueries({ queryKey: ["quotations"] });
      void qc.invalidateQueries({ queryKey: ["leads"] });
      toast.success(
        res.heldForGst
          ? "GST removal approval requested. The quotation will be sent automatically after the manager approves."
          : "Quotation sent to the customer",
      );
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const leads = useMemo(() => leadsQuery.data ?? [], [leadsQuery.data]);
  const isSuperAdmin = me.data?.isSuperAdmin ?? false;
  const activities = useMemo(() => activityQuery.data ?? [], [activityQuery.data]);

  /** Leads with no logged activity yet — they stay flagged "New". */
  const newLeadIds = useMemo(() => {
    const touched = new Set(activities.map((a) => a.lead_id));
    return new Set(
      leads.filter((l) => !touched.has(l.id) && !isClosed(l.status)).map((l) => l.id),
    );
  }, [leads, activities]);

  /**
   * Idle tracking: no activity logged and no follow-up date set →
   * yellow after 1 day, red after 2 days (head is alerted by email too).
   */
  const staleness = useMemo(() => {
    const last = new Map<string, string>();
    for (const a of activities) {
      const prev = last.get(a.lead_id);
      if (!prev || a.completed_at > prev) last.set(a.lead_id, a.completed_at);
    }
    const map = new Map<string, { level: StaleLevel; days: number }>();
    for (const l of leads) {
      map.set(
        l.id,
        staleLevel({
          lead: l,
          lastActivityAt: last.get(l.id) ?? null,
          closed: isClosed(l.status),
        }),
      );
    }
    return map;
  }, [leads, activities]);



  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (filter === "new_only") {
        if (!newLeadIds.has(l.id)) return false;
      } else if (filter !== "all" && toStage(l.status) !== filter) return false;
      if (owner !== "all" && l.assigned_to !== owner) return false;
      if (!q) return true;
      return [l.name, l.phone, l.email, l.city, l.source]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [leads, search, filter, owner, newLeadIds]);

  // Large desks: render in pages of 25 so the list stays fast.
  const [shown, setShown] = useState(25);
  useEffect(() => setShown(25), [search, filter, owner]);
  const page = visible.slice(0, shown);

  const stats = useMemo(() => {
    const openLeads = leads.filter((l) => !isClosed(l.status));
    const won = leads.filter((l) => isConverted(l.status));
    const today = new Date().toISOString().slice(0, 10);
    return {
      total: leads.length,
      open: openLeads.length,
      won: won.length,
      pipeline: openLeads.reduce((s, l) => s + (l.budget ?? 0), 0),
      wonValue: won.reduce((s, l) => s + (l.budget ?? 0), 0),
      due: leads.filter(
        (l) =>
          l.next_follow_up &&
          l.next_follow_up <= today &&
          !isClosed(l.status),
      ).length,
    };
  }, [leads]);

  const canAssign = me.data?.canManageTeam ?? false;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <AppShell>
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div className="min-w-0">
          <p className="eyebrow">Pipeline</p>
          <h1 className="mt-1.5 text-display">
            Lead desk
          </h1>
          <div className="text-muted-foreground mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
            <span>
              <span className="numeral text-foreground">{stats.total}</span> enquiries
            </span>
            <span className="bg-border/70 hidden h-3 w-px sm:block" />
            <span>
              <span className="numeral text-foreground">{stats.open}</span> open
            </span>
            <span className="bg-border/70 hidden h-3 w-px sm:block" />
            <span>
              <span className="numeral text-foreground">{stats.won}</span> qualified
            </span>
            {stats.due > 0 && (
              <span className="bg-destructive/10 text-destructive rounded-full px-2.5 py-0.5 font-semibold">
                {stats.due} follow-up due
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            disabled={visible.length === 0}
            onClick={() =>
              downloadCsv("leads", visible, [
                { header: "Name", value: (l) => l.name },
                { header: "Phone", value: (l) => l.phone },
                { header: "Email", value: (l) => l.email },
                { header: "City", value: (l) => l.city },
                { header: "Source", value: (l) => l.source },
                { header: "Status", value: (l) => l.status },
                { header: "Budget", value: (l) => l.budget },
                { header: "Next follow-up", value: (l) => l.next_follow_up },
                { header: "Created", value: (l) => l.created_at },
              ])
            }
          >
            <Download className="size-4" /> Export CSV
          </Button>
          <Button
            onClick={() => {
              setEditing(null);
              setDialogOpen(true);
            }}
          >
            <Plus className="size-4" /> New lead
          </Button>
        </div>
      </div>



      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: "Open pipeline",
            value: inr(stats.pipeline),
            hint: `${stats.open} live leads`,
          },
          {
            label: "Qualified value",
            value: inr(stats.wonValue),
            hint: `${stats.won} closed won`,
          },
          {
            label: "Conversion",
            value: `${stats.total ? Math.round((stats.won / stats.total) * 100) : 0}%`,
            hint: "qualified / total",
          },
          {
            label: "Activities logged",
            value: String(activities.length),
            hint: "calls, visits & notes",
          },
        ].map((card) => (
          <div key={card.label} className="stat-tile p-5">
            <p className="eyebrow">{card.label}</p>
            <p className="numeral mt-3 text-[1.75rem] leading-none">{card.value}</p>
            <p className="text-muted-foreground mt-2 text-xs">{card.hint}</p>
          </div>
        ))}
      </div>

      <div className="panel mt-6 space-y-5 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2" />
            <Input
              className="pl-10"
              placeholder="Search name, phone, city…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {canAssign && team.length > 1 && (
            <select
              className="border-border bg-card hover:border-foreground/20 focus-visible:border-primary/40 focus-visible:ring-primary/10 h-11 rounded-lg border px-3.5 text-sm transition-all duration-300 outline-none focus-visible:ring-4"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
            >
              <option value="all">Whole team</option>
              {team.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.full_name || "Unnamed"}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {(["all", "new_only", ...LEAD_STATUSES.map((s) => s.value), "lost"] as const).map(
            (s) => {
              const count =
                s === "all"
                  ? leads.length
                  : s === "new_only"
                    ? newLeadIds.size
                    : leads.filter((l) => toStage(l.status) === s).length;
              const active = filter === s;
              return (
                <button
                  key={s}
                  onClick={() => setFilter(s)}
                  className={active ? "pill pill-active" : "pill"}
                >
                  {s === "all"
                    ? "All"
                    : s === "new_only"
                      ? "New"
                      : statusLabel(s)}
                  <span
                    className={`rounded-full px-1.5 text-[10px] font-semibold ${
                      active ? "bg-primary-foreground/20" : "bg-background/70"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            },
          )}
        </div>
      </div>



      <div className="mt-5 space-y-3">
        {leadsQuery.isLoading && (
          <p className="text-muted-foreground py-10 text-center text-sm">Loading…</p>
        )}

        {!leadsQuery.isLoading && visible.length === 0 && (
          <div className="panel px-6 py-14 text-center">
            <p className="text-section">No leads here yet</p>
            <p className="text-muted-foreground mx-auto mt-2 max-w-sm text-sm">
              Add your first enquiry — client name, phone and the kind of project they
              want.
            </p>
          </div>
        )}

        {page.map((lead) => (
          <LeadCard
            key={lead.id}
            lead={lead}
            activities={activities.filter((a) => a.lead_id === lead.id)}
            open={openTimeline === lead.id}
            versions={quoteVersionsQuery.data ?? []}
            versionsLoading={quoteVersionsQuery.isLoading}
            audit={leadAuditQuery.data ?? []}
            auditLoading={leadAuditQuery.isLoading}
            today={today}
            isNewLead={newLeadIds.has(lead.id)}
            stale={staleness.get(lead.id) ?? { level: "ok", days: 0 }}
            isSuperAdmin={isSuperAdmin}
            deadPending={deadMutation.isPending}
            sendVersionPending={sendVersionMutation.isPending}
            nameOf={nameOf}
            actorOf={actorOf}
            onLogActivity={() => setActivityFor(lead)}
            onCreateQuotation={() => {
              setReviseSource(null);
              setQuoteFor(lead);
            }}
            onEdit={() => {
              setEditing(lead);
              setDialogOpen(true);
            }}
            onMarkDead={() => {
              setDeadFor(lead);
              setDeadReason("");
            }}
            onDelete={() => deleteMutation.mutate(lead.id)}
            onToggleTimeline={() => setOpenTimeline(openTimeline === lead.id ? null : lead.id)}
            onViewHistory={setHistoryFor}
            onSendVersion={(id) => sendVersionMutation.mutate(id)}
            onRevise={(source) => {
              setReviseSource(source);
              setQuoteFor(lead);
            }}
          />
        ))}

        {visible.length > page.length ? (
          <div className="flex flex-col items-center gap-2 py-6">
            <Button variant="outline" onClick={() => setShown((n) => n + 25)}>
              Load 25 more leads
            </Button>
            <p className="text-muted-foreground text-xs">
              Showing {page.length} of {visible.length} leads
            </p>
          </div>
        ) : null}
      </div>

      <LeadDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        lead={editing}
        saving={saveMutation.isPending}
        onSubmit={(values) => saveMutation.mutate(values)}
        team={team}
        canAssign={canAssign}
        currentUserId={me.data?.id ?? ""}
      />

      <QuotationDialog
        open={quoteFor !== null}
        onOpenChange={(v) => {
          if (!v) {
            setQuoteFor(null);
            setReviseSource(null);
          }
        }}
        lead={quoteFor}
        defaultRate={settingsQuery.data?.ratePerSqft}
        revise={reviseSource}
        // Construction & Renovation quotes are made by the delivery/design
        // team from inside the project — not from the lead desk.
        hiddenServices={["Construction", "Renovation"]}
        saving={quotationMutation.isPending}
        onSubmit={(values) =>
          quoteFor && quotationMutation.mutate({ leadId: quoteFor.id, ...values })
        }
      />

      <QuotationHistoryDialog
        target={historyFor}
        onOpenChange={(v) => !v && setHistoryFor(null)}
        nameOf={(id) => actorOf(id).name}
      />

      <ActivityDialog
        open={activityFor !== null}
        onOpenChange={(v) => !v && setActivityFor(null)}
        leadId={activityFor?.id ?? null}
        leadName={activityFor?.name ?? ""}
        leadEmail={activityFor?.email ?? null}
        saving={activityMutation.isPending}
        currentFollowUp={activityFor?.next_follow_up ?? null}
        onSubmit={(values, nextFollowUp, notifyClient) =>
          activityMutation.mutate({ values, nextFollowUp, notifyClient })
        }
      />

      <MarkDeadDialog
        lead={deadFor}
        reason={deadReason}
        pending={deadMutation.isPending}
        onReasonChange={setDeadReason}
        onClose={() => {
          setDeadFor(null);
          setDeadReason("");
        }}
        onConfirm={() => {
          if (deadFor) deadMutation.mutate({ id: deadFor.id, notes: deadFor.notes, reason: deadReason });
        }}
      />
    </AppShell>
  );
}
