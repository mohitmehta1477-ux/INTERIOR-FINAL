import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Download } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { AppShell, useCan, useCurrentUser } from "@/components/crm/AppShell";
import { PageHeader } from "@/components/crm/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { db } from "@/lib/crm/db";
import { downloadCsv } from "@/lib/export-csv";

export const Route = createFileRoute("/_authenticated/audit")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Audit trail — Interior Home Expert CRM" },
      {
        name: "description",
        content: "Every lead change, reassignment and logged activity, with who and when.",
      },
      { property: "og:title", content: "Audit trail — Interior Home Expert CRM" },
      {
        property: "og:description",
        content: "Every lead change, reassignment and logged activity, with who and when.",
      },
    ],
  }),
  component: AuditPage,
});

const actionTone: Record<string, string> = {
  created: "bg-primary/12 text-primary",
  updated: "bg-secondary text-secondary-foreground",
  reassigned: "bg-accent/15 text-accent",
  deleted: "bg-destructive/12 text-destructive",
  logged: "bg-chart-3/25 text-foreground",
};

function AuditPage() {
  const me = useCurrentUser();
  const can = useCan();
  const [search, setSearch] = useState("");
  const [actor, setActor] = useState("all");
  const [shown, setShown] = useState(50);

  const allowed = (me.data?.isSuperAdmin ?? false) || can("audit", "view");

  const auditQuery = useQuery({
    queryKey: ["audit"],
    queryFn: () => db.listAudit(300),
    enabled: allowed,
  });
  const teamQuery = useQuery({
    queryKey: ["team"],
    queryFn: () => db.listEmployees(),
    enabled: allowed,
  });


  const team = teamQuery.data ?? [];
  const nameOf = (id: string | null) =>
    team.find((t) => t.id === id)?.full_name || "System";

  const entries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (auditQuery.data ?? []).filter((e) => {
      if (actor !== "all" && e.actor_id !== actor) return false;
      if (!q) return true;
      return [e.entity_label, e.action, e.field_name, e.old_value, e.new_value]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [auditQuery.data, search, actor]);

  // Reset paging whenever the filters change.
  useEffect(() => setShown(50), [search, actor]);
  const page = entries.slice(0, shown);

  const value = (v: string | null) => {
    if (!v) return "empty";
    const match = team.find((t) => t.id === v);
    return match ? match.full_name || "Unnamed" : v;
  };

  const describe = (e: (typeof entries)[number]) => {
    if (e.action === "created") return `created lead "${e.entity_label}"`;
    if (e.action === "deleted") return `deleted lead "${e.entity_label}"`;
    if (e.action === "logged")
      return `logged a ${e.entity_label} activity${e.new_value ? ` — ${e.new_value}` : ""}`;
    if (e.action === "reassigned")
      return `reassigned "${e.entity_label}" from ${value(e.old_value)} to ${value(e.new_value)}`;
    return `changed ${e.field_name?.replace(/_/g, " ")} of "${e.entity_label}" from ${value(e.old_value)} to ${value(e.new_value)}`;
  };

  if (!me.isLoading && !allowed) {
    return (
      <AppShell>
        <PageHeader
          eyebrow="Compliance"
          title="Audit trail"
          subtitle="Only the super admin (or someone granted audit access) can view the audit trail."
        />
      </AppShell>
    );
  }

  return (

    <AppShell>
      <PageHeader
        eyebrow="Compliance"
        title="Audit trail"
        subtitle="Read-only record of every change. Nobody can edit or erase these entries."
        actions={
          <Button
            variant="outline"
            disabled={entries.length === 0}
            onClick={() =>
              downloadCsv("audit-trail", entries, [
                { header: "When", value: (e) => e.created_at },
                { header: "Actor", value: (e) => nameOf(e.actor_id) },
                { header: "Action", value: (e) => e.action },
                { header: "Entity", value: (e) => e.entity_label },
                { header: "Field", value: (e) => e.field_name },
                { header: "From", value: (e) => e.old_value },
                { header: "To", value: (e) => e.new_value },
              ])
            }
          >
            <Download className="size-4" /> Export CSV
          </Button>
        }
      />

      <div className="panel mt-8 flex flex-wrap gap-3 p-5">
        <Input
          className="min-w-[220px] flex-1"
          placeholder="Search lead, field, value…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {team.length > 1 && (
          <select
            className="border-border bg-card hover:border-foreground/20 focus-visible:border-primary/40 focus-visible:ring-primary/10 h-11 rounded-lg border px-3.5 text-sm transition-all duration-300 outline-none focus-visible:ring-4"
            value={actor}
            onChange={(e) => setActor(e.target.value)}
          >
            <option value="all">Everyone</option>
            {team.map((t) => (
              <option key={t.id} value={t.id}>
                {t.full_name || "Unnamed"}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="panel mt-5 divide-border divide-y">
        {auditQuery.isLoading && (
          <p className="text-muted-foreground p-10 text-center text-sm">Loading…</p>
        )}
        {!auditQuery.isLoading && entries.length === 0 && (
          <p className="text-muted-foreground p-10 text-center text-sm">
            No activity recorded yet.
          </p>
        )}
        {page.map((e) => (
          <div key={e.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-1 p-4">
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${actionTone[e.action] ?? "bg-secondary"}`}
            >
              {e.action}
            </span>
            <span className="text-sm font-medium">{nameOf(e.actor_id)}</span>
            <span className="text-sm">{describe(e)}</span>
            <span className="text-muted-foreground ml-auto text-xs">
              {new Date(e.created_at).toLocaleString("en-IN")}
            </span>
          </div>
        ))}
      </div>

      {entries.length > page.length ? (
        <div className="mt-5 flex flex-col items-center gap-2">
          <Button variant="outline" onClick={() => setShown((n) => n + 50)}>
            Load 50 more
          </Button>
          <p className="text-muted-foreground text-xs">
            Showing {page.length} of {entries.length} entries
          </p>
        </div>
      ) : null}
    </AppShell>
  );
}
