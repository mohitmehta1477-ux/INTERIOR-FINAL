import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { RotateCcw } from "lucide-react";
import { useState } from "react";

import { AppShell, useCurrentUser } from "@/components/crm/AppShell";
import { PageHeader } from "@/components/crm/PageHeader";
import { Button } from "@/components/ui/button";
import { isHostingerBackend } from "@/lib/crm/backend";
import { hostingerOps } from "@/lib/crm/hostinger-ops";

export const Route = createFileRoute("/_authenticated/mail-queue")({
  head: () => ({
    meta: [
      { title: "Mail queue — Interior Home Expert CRM" },
      {
        name: "description",
        content: "Every enquiry, password-reset and HR event mail waiting to go out, with its status.",
      },
      { property: "og:title", content: "Mail queue — Interior Home Expert CRM" },
      {
        property: "og:description",
        content: "Every enquiry, password-reset and HR event mail waiting to go out, with its status.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MailQueuePage,
});

type MailJob = {
  eventKey: string;
  recipient: string;
  subject: string;
  status: string;
  attempts: number;
  createdAt: string | null;
  sentAt: string | null;
  availableAt: string | null;
};
type MailQueue = {
  configured: boolean;
  tableMissing: boolean;
  counts: { pending: number; sent: number; failed: number };
  jobs: MailJob[];
};

const TONE: Record<string, string> = {
  pending: "bg-accent/15 text-accent",
  sent: "bg-chart-3/25 text-foreground",
  failed: "bg-destructive/12 text-destructive",
};

function when(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function MailQueuePage() {
  const me = useCurrentUser();
  const allowed = isHostingerBackend && (me.data?.isSuperAdmin ?? false);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  const queue = useQuery({
    queryKey: ["mail-queue"],
    queryFn: async () => hostingerOps.getMailQueue<MailQueue>(),
    enabled: allowed,
  });

  async function retry() {
    setBusy(true);
    try {
      await hostingerOps.retryMailJobs();
      await queryClient.invalidateQueries({ queryKey: ["mail-queue"] });
    } finally {
      setBusy(false);
    }
  }

  if (!allowed) {
    return (
      <AppShell>
        <PageHeader
          eyebrow="Delivery check"
          title="Mail queue"
          subtitle="This screen is for the Super Admin on the Hostinger deployment."
        />
      </AppShell>
    );
  }

  const data = queue.data;
  const pending = data?.counts.pending ?? 0;
  const failed = data?.counts.failed ?? 0;

  return (
    <AppShell>
      <PageHeader
        eyebrow="Delivery check"
        title="Mail queue"
        subtitle={
          queue.isLoading
            ? "Loading…"
            : data?.tableMissing
              ? "The mail table is not imported on this database yet."
              : !data?.configured
                ? "Mail settings are missing, so nothing can be sent."
                : pending === 0 && failed === 0
                  ? "Nothing waiting — every mail went out."
                  : `${pending} waiting, ${failed} failed.`
        }
      />

      {queue.error && <p className="text-destructive mt-6 text-sm">{(queue.error).message}</p>}

      {data && (
        <>
          {!data.configured && (
            <p className="bg-destructive/10 text-destructive mt-6 rounded-lg p-4 text-sm">
              Mail settings are not reachable by the server. Check the SMTP user and password on the host, then
              redeploy.
            </p>
          )}
          {data.tableMissing && (
            <p className="bg-accent/15 text-accent mt-6 rounded-lg p-4 text-sm">
              Import <code>deploy/hostinger/mysql/all-additive-tables.sql</code> on this database to start queueing
              mails.
            </p>
          )}

          <div className="mt-8 grid gap-4 sm:grid-cols-3">
            {[
              { label: "Waiting", n: pending },
              { label: "Sent", n: data.counts.sent },
              { label: "Failed", n: failed },
            ].map(({ label, n }) => (
              <section key={label} className="panel p-5">
                <p className="text-muted-foreground text-xs uppercase">{label}</p>
                <p className="text-3xl font-semibold">{n}</p>
              </section>
            ))}
          </div>

          {failed > 0 && (
            <Button className="mt-6" size="sm" onClick={retry} disabled={busy}>
              <RotateCcw className="mr-2 size-4" />
              {busy ? "Retrying…" : `Retry ${failed} failed`}
            </Button>
          )}

          <section className="panel mt-6 overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="text-muted-foreground border-b text-left text-xs uppercase">
                <tr>
                  <th className="p-3">To</th>
                  <th className="p-3">Subject</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Tries</th>
                  <th className="p-3">Requested</th>
                  <th className="p-3">Sent</th>
                </tr>
              </thead>
              <tbody>
                {data.jobs.map((job) => (
                  <tr key={job.eventKey} className="border-b last:border-0">
                    <td className="p-3 whitespace-nowrap">{job.recipient}</td>
                    <td className="max-w-[22rem] truncate p-3" title={job.subject}>
                      {job.subject}
                    </td>
                    <td className="p-3">
                      <span className={`rounded px-2 py-0.5 text-xs font-semibold ${TONE[job.status] ?? "bg-secondary"}`}>
                        {job.status}
                      </span>
                    </td>
                    <td className="p-3">{job.attempts}</td>
                    <td className="text-muted-foreground p-3 whitespace-nowrap">{when(job.createdAt)}</td>
                    <td className="text-muted-foreground p-3 whitespace-nowrap">{when(job.sentAt)}</td>
                  </tr>
                ))}
                {!queue.isLoading && data.jobs.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-muted-foreground p-6 text-center">
                      No mail has been requested yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </section>
        </>
      )}
    </AppShell>
  );
}
