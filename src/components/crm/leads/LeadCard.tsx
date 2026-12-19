import { CalendarClock, Lock, Sparkles, Trash2 } from "lucide-react";
import { type QuotationHistoryTarget } from "@/components/crm/QuotationHistoryDialog";
import { type ReviseSource } from "@/components/crm/QuotationDialog";
import { Button } from "@/components/ui/button";
import { staleCardTone, staleChipTone, staleLabel, type StaleLevel } from "@/lib/crm/staleness";
import { type LeadQuotationRow } from "@/lib/quotations.functions";
import { activityLabel, isClosed, isConverted, projectTypeLabel, statusLabel, statusTone, type Activity, type AuditEntry, type Lead } from "@/lib/crm/types";
import { inr } from "@/lib/crm/money";
import { toNumber } from "@/lib/checked";


/** Human distance between today and the scheduled follow-up date. */
function followUpRelative(date: string, today: string) {
  const days = Math.round(
    (new Date(date + "T00:00:00").getTime() - new Date(today + "T00:00:00").getTime()) /
      86400000,
  );
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "1 day overdue";
  return days < 0 ? `${-days} days overdue` : `in ${days} days`;
}

const quoteStatusTone: Record<string, string> = {
  sent: "bg-accent/15 text-accent",
  approved: "bg-emerald-500/15 text-emerald-600",
  paid: "bg-emerald-500/15 text-emerald-600",
  declined: "bg-destructive/12 text-destructive",
  superseded: "bg-secondary text-secondary-foreground",
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground text-[10px] tracking-[0.14em] uppercase">
        {label}
      </dt>
      <dd className="mt-0.5 truncate text-sm font-medium">{children}</dd>
    </div>
  );
}


const fmt = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

type Person = { name: string; email: string | null };

interface LeadCardProps {
  lead: Lead;
  /** This lead's logged activities, newest first as the page loaded them. */
  activities: Activity[];
  /** Whether the timeline under the card is expanded. */
  open: boolean;
  versions: LeadQuotationRow[];
  versionsLoading: boolean;
  audit: AuditEntry[];
  auditLoading: boolean;
  today: string;
  /** A lead stays "New" until the first follow-up or activity is logged. */
  isNewLead: boolean;
  stale: { level: StaleLevel; days: number };
  isSuperAdmin: boolean;
  deadPending: boolean;
  sendVersionPending: boolean;
  nameOf: (id: string | null) => string;
  actorOf: (id: string | null) => Person;
  onLogActivity: () => void;
  onCreateQuotation: () => void;
  onEdit: () => void;
  onMarkDead: () => void;
  onDelete: () => void;
  onToggleTimeline: () => void;
  onViewHistory: (target: QuotationHistoryTarget) => void;
  onSendVersion: (quotationId: string) => void;
  onRevise: (source: ReviseSource) => void;
}

/** One lead on the leads desk: its details, actions, quotation versions and timeline. */
export function LeadCard({
  lead, activities, open, versions, versionsLoading, audit, auditLoading, today, isNewLead, stale,
  isSuperAdmin, deadPending, sendVersionPending, nameOf, actorOf, onLogActivity, onCreateQuotation,
  onEdit, onMarkDead, onDelete, onToggleTimeline, onViewHistory, onSendVersion, onRevise,
}: LeadCardProps) {
  const leadActivities = activities;
      const quoteVersions: LeadQuotationRow[] =
        open ? versions : [];
      // A logged follow-up already appears as one activity entry; skip the
      // audit rows for the same change so the trail shows a single entry.
      const auditEntries =
        open
          ? audit.filter(
              (e) =>
                e.entity_id === lead.id &&
                e.entity_type !== "activity" &&
                e.field_name !== "outcome" &&
                e.field_name !== "next_follow_up" &&
                e.action !== "logged" &&
                e.action !== "follow_up_scheduled",
            )
          : [];

      const timeline = [
        ...leadActivities.map((a) => ({
          key: `a-${a.id}`,
          kind: "activity" as const,
          at: a.completed_at,
          actor: actorOf(a.user_id),
          title: activityLabel(a.activity_type),
          detail: [
            a.outcome,
            a.notes,
            a.duration_minutes ? `${a.duration_minutes} min` : null,
            a.scheduled_for
              ? `Next follow-up ${new Date(a.scheduled_for).toLocaleDateString("en-IN", { dateStyle: "medium" })}`
              : null,
          ]
            .filter(Boolean)
            .join(" · "),
        })),
        ...auditEntries.map((e) => ({
          key: `e-${e.id}`,
          kind: "audit" as const,
          at: e.created_at,
          actor: actorOf(e.actor_id),
          title:
            e.field_name === "status"
              ? "Status changed"
              : e.field_name === "assigned_to"
                ? "Assignment changed"
                : e.field_name
                  ? `${e.field_name.replace(/_/g, " ")} updated`
                  : e.action,
          detail:
            e.field_name === "status"
              ? `${statusLabel(e.old_value ?? "")} → ${statusLabel(e.new_value ?? "")}`
              : e.field_name === "assigned_to"
                ? `${nameOf(e.old_value)} → ${nameOf(e.new_value)}`
                : [e.old_value, e.new_value].filter(Boolean).join(" → "),
        })),
      ].toSorted((x, y) => y.at.localeCompare(x.at));
      const overdue =
        lead.next_follow_up &&
        lead.next_follow_up <= today &&
        !isClosed(lead.status);
      const dead = lead.status === "lost";
      const locked = (isConverted(lead.status) || dead) && !isSuperAdmin;
      return (
        <article
          className={`panel-interactive overflow-hidden ${staleCardTone[stale.level]}`}
        >

          <div className="grid gap-5 p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:p-6">
            <div className="flex min-w-0 gap-4">
              <span className="bg-primary/8 text-primary ring-primary/10 flex size-12 shrink-0 items-center justify-center rounded-full text-section ring-1">
                {lead.name.trim().charAt(0).toUpperCase() || "?"}
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-section">
                    {lead.name}
                  </h2>
                  {lead.lead_code && (

                    <span className="text-muted-foreground font-mono text-[11px]">
                      {lead.lead_code}
                    </span>
                  )}
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusTone[lead.status]}`}
                  >
                    {statusLabel(lead.status)}
                  </span>
                  {isNewLead && (
                    <span className="bg-emerald-500/15 text-emerald-600 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide uppercase">
                      <Sparkles className="size-3" /> New
                    </span>
                  )}
                  {overdue && (
                    <span className="bg-destructive/12 text-destructive inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                      <CalendarClock className="size-3" /> Follow-up due
                    </span>
                  )}
                  {stale.level !== "ok" && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${staleChipTone[stale.level]}`}
                    >
                      <CalendarClock className="size-3" />
                      {staleLabel(stale.level, stale.days)}
                    </span>
                  )}

                  {locked && (
                    <span className="border-border text-muted-foreground inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold">
                      <Lock className="size-3" /> Locked
                    </span>
                  )}
                </div>

                <dl className="mt-3 grid gap-x-6 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  <Field label="Project">
                    {projectTypeLabel(lead.project_type)}
                  </Field>
                  <Field label="Location">
                    {[lead.city, lead.state].filter(Boolean).join(", ") || "—"}
                  </Field>
                  <Field label="Source">{lead.source || "—"}</Field>
                  <Field label="Phone">{lead.phone || "—"}</Field>
                  <Field label="Email">
                    <span className="truncate">{lead.email || "—"}</span>
                  </Field>
                  <Field label="Owner">
                    {stale.level === "ok" ? (
                      nameOf(lead.assigned_to)
                    ) : (
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 font-semibold ${staleChipTone[stale.level]}`}
                        title={staleLabel(stale.level, stale.days)}
                      >
                        {nameOf(lead.assigned_to)}
                      </span>
                    )}
                  </Field>

                  {lead.requirement && (
                    <Field label="Requirement">{lead.requirement}</Field>
                  )}
                  {lead.bhk && <Field label="Configuration">{lead.bhk}</Field>}
                  {lead.area_sqft ? (
                    <Field label="Area (sq. ft.)">
                      {toNumber(lead.area_sqft).toLocaleString("en-IN")}
                    </Field>
                  ) : null}
                </dl>

                {lead.next_follow_up && !isClosed(lead.status) && (
                  <div
                    className={`mt-4 inline-flex items-center gap-3 rounded-xl px-4 py-2.5 ring-1 ${
                      overdue
                        ? "bg-destructive/10 text-destructive ring-destructive/20"
                        : "bg-primary/8 text-primary ring-primary/15"
                    }`}
                  >
                    <CalendarClock className="size-5 shrink-0" />
                    <div className="leading-tight">
                      <p className="text-[10px] font-semibold tracking-[0.14em] uppercase opacity-80">
                        Next follow-up
                      </p>
                      <p className="numeral text-base font-semibold">
                        {new Date(lead.next_follow_up).toLocaleDateString("en-IN", {
                          dateStyle: "medium",
                        })}
                        <span className="ml-2 text-xs font-medium opacity-80">
                          {followUpRelative(lead.next_follow_up, today)}
                        </span>
                      </p>
                    </div>
                  </div>
                )}

                {lead.notes && (
                  <p className="bg-secondary/45 text-foreground/80 mt-4 rounded-lg px-3.5 py-2.5 text-sm leading-relaxed">
                    {lead.notes}
                  </p>
                )}
              </div>
            </div>

            <div className="hairline flex shrink-0 flex-col items-start gap-4 sm:items-end sm:border-l sm:pl-6">
              <div className="sm:text-right">
                <p className="eyebrow">Budget</p>
                <p className="numeral mt-1.5 text-2xl">{inr(lead.budget)}</p>
              </div>
              <div className="flex flex-wrap gap-2 sm:justify-end">
                {!locked && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={onLogActivity}
                  >
                    Log activity
                  </Button>
                )}
                {!locked && !dead && (
                  <Button
                    size="sm"
                    onClick={onCreateQuotation}
                  >
                    Create quotation
                  </Button>
                )}
                {!locked && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={onEdit}
                    >
                      Edit
                    </Button>
                    {!dead && !isConverted(lead.status) && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={deadPending}
                        onClick={onMarkDead}
                      >
                        Mark dead
                      </Button>
                    )}
                    {isSuperAdmin && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${lead.name}`}
                        onClick={() => {
                          if (window.confirm(`Delete lead "${lead.name}"? This cannot be undone.`))
                            onDelete();
                        }}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          <button
            onClick={onToggleTimeline}
            className="hairline bg-secondary/35 text-muted-foreground hover:bg-secondary/60 hover:text-foreground w-full border-t px-5 py-3 text-left text-[0.7rem] font-semibold tracking-[0.08em] uppercase transition-colors duration-300 sm:px-6"
          >
            {leadActivities.length} activities · full trail
            {open ? " — hide" : " — view timeline"}
          </button>

          {open && (
            <div className="hairline border-t px-5 py-5 sm:px-6">
              <section className="bg-secondary/35 mb-5 rounded-xl p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="eyebrow">Quotation versions</p>
                  {versionsLoading && (
                    <span className="text-muted-foreground text-xs">Loading…</span>
                  )}
                </div>

                {!versionsLoading && quoteVersions.length === 0 && (
                  <p className="text-muted-foreground mt-2 text-sm">
                    No quotation has been raised for this lead yet.
                  </p>
                )}

                <ol className="mt-3 space-y-2">
                  {quoteVersions.map((q) => (
                    <li
                      key={q.id}
                      className="border-border bg-card flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3.5 py-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs">{q.quote_number}</span>
                          <span className="bg-background rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase">
                            v{q.version}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase ${
                              quoteStatusTone[
                                q.superseded_at ? "superseded" : q.status
                              ] ?? "bg-secondary text-secondary-foreground"
                            }`}
                          >
                            {q.superseded_at ? "Superseded" : q.status}
                          </span>
                        </div>
                        <p className="numeral mt-1 text-sm font-semibold">
                          {inr(q.total_amount)}
                          <span className="text-muted-foreground ml-2 text-xs font-normal">
                            advance {inr(q.advance_amount)}
                            {q.discount_percent
                              ? ` · ${q.discount_percent}% off`
                              : ""}
                          </span>
                        </p>
                        {q.revision_note && (
                          <p className="text-muted-foreground mt-0.5 text-xs">
                            {q.revision_note}
                          </p>
                        )}
                        <p className="text-muted-foreground mt-0.5 text-xs">
                          {fmt(q.created_at)} · {actorOf(q.created_by).name}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <a
                          href={`/q/${q.public_token}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-muted-foreground hover:text-foreground text-xs underline"
                        >
                          Open link
                        </a>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            onViewHistory({
                              id: q.id,
                              quoteNumber: q.quote_number,
                              version: q.version,
                            })
                          }
                        >
                          View history
                        </Button>
                        <Button variant="ghost" size="sm" asChild>
                          <a
                            href={`/q/${q.public_token}/print`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            PDF
                          </a>
                        </Button>
                        {q.status === "draft" && (
                          <Button
                            size="sm"
                            disabled={sendVersionPending}
                            onClick={() => onSendVersion(q.id)}
                          >
                            Send to client
                          </Button>
                        )}
                        {q.status !== "paid" && !locked && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              onRevise({
                                id: q.id,
                                version: q.version,
                                quote_number: q.quote_number,
                                items: (q.items ?? []),
                                apons: q.apons,
                                mrp: q.mrp,
                                gst_enabled: q.gst_enabled,
                                advance_amount: q.advance_amount,
                                rate_per_sqft: q.rate_per_sqft,
                                purpose: q.purpose ?? null,
                                special_requirements:
                                  q.special_requirements ?? null,
                              });
                            }}
                          >
                            Revise quotation
                          </Button>
                        )}
                      </div>

                    </li>
                  ))}
                </ol>
              </section>

              {auditLoading && (
                <p className="loading-state text-muted-foreground text-sm">Loading timeline…</p>
              )}
              <ol className="space-y-3">
                {timeline.length === 0 && !auditLoading && (
                  <li className="text-muted-foreground text-sm">
                    Nothing recorded yet.
                  </li>
                )}
                {timeline.map((item) => (
                  <li key={item.key} className="border-border/70 border-l-2 pl-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{item.title}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase ${
                          item.kind === "activity"
                            ? "bg-secondary text-secondary-foreground"
                            : "bg-accent/15 text-accent"
                        }`}
                      >
                        {item.kind === "activity" ? "Activity" : "Change"}
                      </span>
                    </div>
                    {item.detail && (
                      <p className="mt-0.5 text-sm leading-relaxed">{item.detail}</p>
                    )}
                    <p className="text-muted-foreground mt-0.5 text-xs">
                      {fmt(item.at)} · {item.actor.name}
                      {item.actor.email ? ` · ${item.actor.email}` : ""}
                    </p>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </article>
      );
}
