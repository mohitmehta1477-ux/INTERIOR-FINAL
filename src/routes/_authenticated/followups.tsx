import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { BellRing, CalendarClock, Phone } from "lucide-react";

import { AppShell, useCurrentUser } from "@/components/crm/AppShell";
import { PageHeader, SectionTitle } from "@/components/crm/PageHeader";
import { db } from "@/lib/crm/db";
import { isClosed, statusLabel } from "@/lib/crm/types";
import { Button } from "@/components/ui/button";
import { isHostingerBackend } from "@/lib/crm/backend";
import { useHostingerFollowUpEditor } from "@/components/crm/HostingerFollowUpEditor";
import { useToday } from "@/hooks/use-today";

export const Route = createFileRoute("/_authenticated/followups")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Follow-ups — Interior Home Expert CRM" },
      {
        name: "description",
        content: "Overdue and upcoming client follow-ups sorted by date.",
      },
      { property: "og:title", content: "Follow-ups — Interior Home Expert CRM" },
      {
        property: "og:description",
        content: "Overdue and upcoming client follow-ups sorted by date.",
      },
    ],
  }),
  component: FollowUpsPage,
});

function FollowUpsPage() {
  const leadsQuery = useQuery({ queryKey: ["leads"], queryFn: () => db.listLeads(), refetchInterval: 30000, refetchOnWindowFocus: 'always' });
  const teamQuery = useQuery({ queryKey: ["team"], queryFn: () => db.listEmployees() });
  const me = useCurrentUser();
  const { editFollowUp, latest, activityError, followUpDialog } = useHostingerFollowUpEditor();
  const team = teamQuery.data ?? [];
  const nameOf = (id: string | null) =>
    team.find((t) => t.id === id)?.full_name || "Unassigned";

  const today = useToday();
  const items = (leadsQuery.data ?? [])
    .filter((l) => l.next_follow_up && !isClosed(l.status))
    .toSorted((a, b) => (a.next_follow_up ?? "").localeCompare(b.next_follow_up ?? ""));

  const overdue = items.filter((l) => (l.next_follow_up ?? "").slice(0, 10) <= today);
  const upcoming = items.filter((l) => (l.next_follow_up ?? "").slice(0, 10) > today);

  // Highlighted heads-up for the person the lead is assigned to.
  const myId = me.data?.id ?? null;
  const mine = items.filter((l) => l.assigned_to === myId);
  const mineOverdue = mine.filter((l) => (l.next_follow_up ?? "").slice(0, 10) <= today);

  const row = (l: (typeof items)[number], late: boolean) => (
    <article
      key={l.id}
      className="panel-interactive flex flex-wrap items-center justify-between gap-4 p-5"
    >
      <div className="flex min-w-0 items-center gap-3.5">
        <span className="bg-primary/8 text-primary ring-primary/10 flex size-10 shrink-0 items-center justify-center rounded-full font-display text-base font-semibold ring-1">
          {l.name.trim().charAt(0).toUpperCase() || "?"}
        </span>
        <div className="min-w-0">
        <h3 className="break-words font-display text-base font-semibold">{l.name}</h3>
        <p className="text-muted-foreground mt-0.5 break-words text-xs">
          {statusLabel(l.status)} · {nameOf(l.assigned_to)}
        </p>
        {latest.get(l.id) && <div className="mt-2 text-sm">{latest.get(l.id)?.outcome && <p className="font-medium">{latest.get(l.id)?.outcome}</p>}<p className="whitespace-pre-wrap break-words text-muted-foreground">{latest.get(l.id)?.notes}</p></div>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
      {l.phone && <a href={`tel:${l.phone}`} className="inline-flex items-center gap-1.5 text-sm text-primary"><Phone className="size-4 shrink-0" />{l.phone}</a>}
      <span
        className={`numeral rounded-full px-3 py-1 text-[0.7rem] ${
          late
            ? "bg-destructive/10 text-destructive"
            : "bg-secondary text-secondary-foreground"
        }`}
      >
        {new Date(l.next_follow_up ?? "").toLocaleDateString("en-IN")}
      </span>
      {isHostingerBackend && <Button size="sm" variant="outline" onClick={() => editFollowUp(l)}><CalendarClock className="size-4" />Update follow-up</Button>}
      </div>
    </article>
  );

  return (
    <AppShell>
      <PageHeader
        eyebrow="Schedule"
        title="Follow-ups"
        subtitle={`${overdue.length} due now · ${upcoming.length} upcoming`}
      />
      {leadsQuery.error && <p role="alert" className="mt-4 text-destructive">{leadsQuery.error.message}</p>}
      {activityError && <p role="alert" className="mt-4 text-destructive">{activityError.message}</p>}
      {leadsQuery.isPending && <p className="mt-4 text-muted-foreground">Loading follow-ups…</p>}

      {mine.length > 0 && (
        <div
          className={`mt-6 flex flex-wrap items-center gap-3 rounded-xl px-4 py-3 ring-1 ${
            mineOverdue.length > 0
              ? "bg-destructive/10 text-destructive ring-destructive/20"
              : "bg-primary/8 text-primary ring-primary/15"
          }`}
        >
          <BellRing className="size-5 shrink-0" />
          <p className="text-sm leading-tight">
            <span className="font-semibold">
              {mineOverdue.length > 0
                ? `${mineOverdue.length} follow-up${mineOverdue.length > 1 ? "s" : ""} assigned to you are due`
                : `Your next follow-up is on ${new Date(mine[0]?.next_follow_up ?? "").toLocaleDateString("en-IN", { dateStyle: "medium" })}`}
            </span>
            <span className="ml-2 opacity-80">
              {mineOverdue.length > 0
                ? `Earliest: ${mineOverdue[0]?.name}`
                : mine[0]?.name}
            </span>
          </p>
        </div>
      )}


      <section className="mt-8 space-y-3">
        <SectionTitle>Due now</SectionTitle>
        {overdue.length === 0 ? (
          <p className="text-muted-foreground text-sm">Nothing pending. Well done.</p>
        ) : (
          overdue.map((l) => row(l, true))
        )}
      </section>

      <section className="mt-10 space-y-3">
        <SectionTitle>Upcoming</SectionTitle>
        {upcoming.length === 0 ? (
          <p className="text-muted-foreground text-sm">No scheduled follow-ups.</p>
        ) : (
          upcoming.map((l) => row(l, false))
        )}
      </section>
      {followUpDialog}
    </AppShell>
  );
}
