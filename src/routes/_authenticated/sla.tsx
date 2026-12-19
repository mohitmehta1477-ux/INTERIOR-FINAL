import { useQuery } from "@tanstack/react-query";
import { hostingerOps, useCrmFn } from "@/lib/crm/hostinger-ops";
import { createFileRoute, Link } from "@tanstack/react-router";

import { AppShell } from "@/components/crm/AppShell";
import { PageHeader } from "@/components/crm/PageHeader";
import { Button } from "@/components/ui/button";
import { getSlaBoard, type SlaItem } from "@/lib/sla.functions";

export const Route = createFileRoute("/_authenticated/sla")({
  head: () => ({
    meta: [
      { title: "SLA board — Interior Home Expert CRM" },
      { name: "description", content: "Overdue leads, quotations, approvals and projects by team and person." },
      { property: "og:title", content: "SLA board — Interior Home Expert CRM" },
      { property: "og:description", content: "Overdue leads, quotations, approvals and projects by team and person." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SlaPage,
});

const KIND: Record<SlaItem["kind"], string> = {
  lead: "Lead", quotation: "Quotation", approval: "Approval",
  refund: "Refund", payment: "Payment", project: "Project",
};

function late(h: number) {
  return h < 24 ? `${h}h late` : `${Math.floor(h / 24)}d ${h % 24}h late`;
}

function countBy(items: SlaItem[], key: (i: SlaItem) => string) {
  const m = new Map<string, number>();
  for (const i of items) m.set(key(i), (m.get(key(i)) ?? 0) + 1);
  return [...m.entries()].toSorted((a, b) => b[1] - a[1]);
}

function SlaPage() {
  const fetchBoard = useCrmFn(getSlaBoard, hostingerOps.getSlaBoard);
  const q = useQuery({ queryKey: ["sla-board"], queryFn: () => fetchBoard() });
  const items = q.data?.items ?? [];
  const teams = countBy(items, (i) => i.teamName);
  const people = countBy(items, (i) => i.ownerName);

  return (
    <AppShell>
      <PageHeader
        eyebrow="Service levels"
        title="SLA board"
        subtitle={
          teams[0]
            ? `${items.length} overdue item${items.length === 1 ? "" : "s"} — ${teams[0][0]} is breaking SLA the most.`
            : "Nothing overdue right now."
        }
      />
      {q.isLoading && <p className="loading-state text-muted-foreground mt-6 text-sm">Loading…</p>}
      {q.error && <p className="text-destructive mt-6 text-sm">{(q.error).message}</p>}

      <div className="mt-8 grid gap-4 md:grid-cols-2">
        {[{ label: "By team", rows: teams }, { label: "By person", rows: people }].map(({ label, rows }) => (
          <section key={label} className="panel p-5">
            <h2 className="text-section mb-3">{label}</h2>
            {rows.length === 0 && <p className="text-muted-foreground text-sm">—</p>}
            <ul className="space-y-2">
              {rows.map(([name, n], idx) => (
                <li key={name} className="flex items-center justify-between text-sm">
                  <span className={idx === 0 ? "text-destructive font-semibold" : ""}>{name}</span>
                  <span className="bg-destructive/10 text-destructive rounded-full px-2 py-0.5 text-xs font-semibold">{n}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <section className="panel mt-6 overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="text-muted-foreground border-b text-left text-xs uppercase">
            <tr><th className="p-3">Type</th><th className="p-3">Item</th><th className="p-3">Late by</th><th className="p-3">Responsible</th><th className="p-3">Team</th><th className="p-3" /></tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={`${i.kind}-${i.id}-${i.title}`} className="border-b last:border-0">
                <td className="p-3"><span className="bg-secondary rounded px-2 py-0.5 text-xs">{KIND[i.kind]}</span></td>
                <td className="p-3">{i.title}</td>
                <td className="text-destructive p-3 font-medium whitespace-nowrap">{late(i.lateHours)}</td>
                <td className="p-3">{i.ownerName}</td>
                <td className="p-3">{i.teamName}</td>
                <td className="p-3 text-right">
                  <Button asChild size="sm" variant="outline"><Link to={i.to}>Open</Link></Button>
                </td>
              </tr>
            ))}
            {!q.isLoading && items.length === 0 && (
              <tr><td colSpan={6} className="text-muted-foreground p-6 text-center">All clear — no overdue items.</td></tr>
            )}
          </tbody>
        </table>
      </section>
    </AppShell>
  );
}
