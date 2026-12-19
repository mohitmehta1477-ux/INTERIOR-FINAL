import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { Download, Receipt } from "lucide-react";
import { toast } from "sonner";

import { AppShell, useCurrentUser } from "@/components/crm/AppShell";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/crm/PageHeader";
import { RefundsPanel } from "@/components/crm/RefundsPanel";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  assignPaymentRequest,
  decidePaymentRequest,
  listPaymentRequests,
} from "@/lib/finance.functions";
import { db } from "@/lib/crm/db";
import { downloadCsv } from "@/lib/export-csv";
import { FINANCE_ROLES } from "@/lib/crm/types";
import { isHostingerBackend } from '@/lib/crm/backend';
import { HostingerFinanceDesk } from '@/components/crm/HostingerFinanceDesk';
import { toNumber } from "@/lib/checked";

export const Route = createFileRoute("/_authenticated/payments")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Finance desk — Interior Home Expert CRM" },
      {
        name: "description",
        content:
          "Verify customer advance payments, assign them across the finance team and confirm receipts.",
      },
      { property: "og:title", content: "Finance desk — Interior Home Expert CRM" },
      {
        property: "og:description",
        content:
          "Verify customer advance payments, assign them across the finance team and confirm receipts.",
      },
    ],
  }),
  component: () => isHostingerBackend ? <HostingerFinanceDesk /> : <PaymentsPage />,
});

const inr = (n: number) =>
  "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n || 0);

const STATUS_LABEL: Record<string, string> = {
  pending: "Awaiting assignment",
  assigned: "Under verification",
  confirmed: "Confirmed",
  rejected: "Rejected",
};

function PaymentsPage() {
  const me = useCurrentUser();
  const qc = useQueryClient();
  const load = useServerFn(listPaymentRequests);
  const assign = useServerFn(assignPaymentRequest);
  const decide = useServerFn(decidePaymentRequest);

  const [notes, setNotes] = useState<Record<string, string>>({});

  const roles = me.data?.roles ?? [];
  const isSuperAdmin = me.data?.isSuperAdmin ?? false;
  const isFinance = roles.some((r) => FINANCE_ROLES.includes(r));
  // Sales head can watch his team's collections, but cannot act on them.
  const readOnly = !isSuperAdmin && !isFinance;
  const canOpen = isSuperAdmin || isFinance || roles.includes("sales_head");
  const isFinanceLead = isSuperAdmin || roles.includes("finance_head");
  // A member holding a request can forward it further down their own team.
  const canAssign = (assignedTo: string | null) =>
    !readOnly && (isFinanceLead || (Boolean(me.data?.id) && assignedTo === me.data?.id));


  const requests = useQuery({
    queryKey: ["payment-requests"],
    queryFn: () => load({}),
    enabled: canOpen,
  });

  const team = useQuery({
    queryKey: ["team"],
    queryFn: () => db.listEmployees(),
    enabled: canOpen,
  });


  const invalidate = () => qc.invalidateQueries({ queryKey: ["payment-requests"] });

  // Live desk: a new customer payment or a teammate's decision shows up without a refresh.
  useEffect(() => {
    if (!canOpen) return;
    const channel = supabase
      .channel("finance-desk-payment-requests")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "payment_requests" },
        () => {
          void qc.invalidateQueries({ queryKey: ["payment-requests"] });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [canOpen, qc]);

  const assignMutation = useMutation({
    mutationFn: (vars: { requestId: string; assignedTo: string | null }) =>
      assign({ data: vars }),
    onSuccess: () => {
      void invalidate();
      toast.success("Request assigned.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const decideMutation = useMutation({
    mutationFn: (vars: {
      requestId: string;
      decision: "confirm" | "reject";
      notes: string | null;
    }) => decide({ data: vars }),
    onSuccess: (_res, vars) => {
      void invalidate();
      toast.success(
        vars.decision === "confirm"
          ? "Payment confirmed — project created and customer login sent."
          : "Payment rejected.",
      );
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (me.isLoading) {
    return (
      <AppShell>
        <p className="loading-state text-muted-foreground text-sm">Loading…</p>
      </AppShell>
    );
  }

  if (!canOpen) {
    return (
      <AppShell>
        <PageHeader
          eyebrow="Finance"
          title="Finance desk"
          subtitle="Only the finance team can open this desk."
        />
      </AppShell>
    );
  }

  const financeTeam = (team.data ?? []).filter((e) =>
    e.roles.some((r) => FINANCE_ROLES.includes(r)),
  );
  // The head sees the whole finance team; a member can only forward downwards.
  const assignableFor = (assignedTo: string | null) =>
    isFinanceLead
      ? financeTeam
      : financeTeam.filter(
          (m) => m.manager_id === me.data?.id || m.id === assignedTo,
        );

  const nameOf = (id: string | null) =>
    (team.data ?? []).find((e) => e.id === id)?.full_name ?? null;

  const rows = requests.data ?? [];

  return (
    <AppShell>
      <PageHeader
        eyebrow="Finance"
        title="Finance desk"
        subtitle={
          readOnly
            ? "Read-only view of your team's payments and receipts."
            : "Verify advance payments, assign them across the team and confirm receipts."
        }
        actions={
          <Button
            variant="outline"
            disabled={rows.length === 0}
            onClick={() =>
              downloadCsv("payment-requests", rows, [
                { header: "Customer", value: (r) => r.customer_name },
                { header: "Email", value: (r) => r.customer_email },
                { header: "Amount", value: (r) => r.amount },
                { header: "Purpose", value: (r) => r.purpose },
                { header: "Method", value: (r) => r.method },
                { header: "Status", value: (r) => r.status },
                { header: "Raised at", value: (r) => r.created_at },
              ])
            }
          >
            <Download className="size-4" /> Export CSV
          </Button>
        }
      />

      {requests.isLoading ? (
        <p className="loading-state text-muted-foreground mt-8 text-sm">Loading requests…</p>
      ) : rows.length === 0 ? (
        <div className="panel mt-8 p-10 text-center">
          <p className="eyebrow">Nothing to verify</p>
          <p className="text-muted-foreground mt-2 text-sm">
            Payment requests raised by customers will land here.
          </p>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => {
            const open =
              !readOnly && (r.status === "pending" || r.status === "assigned");
            return (
              <section key={r.id} className="panel flex flex-col gap-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="eyebrow text-[11px]">
                    {r.purpose === "balance" ? "Balance collection" : "Advance"} ·{" "}
                    {r.method === "cash" ? "Cash payment" : "Online payment"}
                  </p>
                  <span className="pill pill-active shrink-0 text-[11px]">
                    {STATUS_LABEL[r.status] ?? r.status}
                  </span>
                </div>

                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{r.customer_name}</p>
                  <p className="text-section mt-0.5">{inr(toNumber(r.amount))}</p>
                  <p className="text-muted-foreground mt-1 truncate text-xs">
                    {r.customer_email || "No email"} ·{" "}
                    {new Date(r.created_at).toLocaleString("en-IN", {
                      day: "2-digit",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                  {r.customer_note ? (
                    <p className="text-muted-foreground mt-1 line-clamp-2 text-xs italic">
                      “{r.customer_note}”
                    </p>
                  ) : null}
                  {r.assigned_to ? (
                    <p className="text-muted-foreground mt-1 text-[11px]">
                      Assigned to {nameOf(r.assigned_to) ?? "a team member"}
                    </p>
                  ) : null}
                </div>

                {r.proof_url ? (
                  <a
                    href={r.proof_url}
                    target="_blank"
                    rel="noreferrer"
                    className="block overflow-hidden rounded-lg border"
                  >
                    <img
                      src={r.proof_url}
                      alt={`Payment screenshot from ${r.customer_name}`}
                      className="h-28 w-full object-cover"
                      loading="lazy"
                    />
                  </a>
                ) : null}

                <div className="mt-auto space-y-2">
                  {canAssign(r.assigned_to) && open ? (
                    <div className="flex items-center gap-2">
                      <span className="eyebrow shrink-0 text-[11px]">
                        {isFinanceLead ? "Assign" : "Forward"}
                      </span>
                      <select
                        className="hairline bg-card h-8 min-w-0 flex-1 rounded-lg border px-2 text-xs"
                        value={r.assigned_to ?? ""}
                        onChange={(e) =>
                          assignMutation.mutate({
                            requestId: r.id,
                            assignedTo: e.target.value || null,
                          })
                        }
                      >
                        <option value="">Unassigned</option>
                        {assignableFor(r.assigned_to).map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.full_name || m.email}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}

                  {open ? (
                    <>
                      <Textarea
                        rows={2}
                        className="text-xs"
                        placeholder="Notes (reference no., receipt, remarks)"
                        value={notes[r.id] ?? ""}
                        onChange={(e) =>
                          setNotes((prev) => ({ ...prev, [r.id]: e.target.value }))
                        }
                      />
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          className="h-8 flex-1 text-xs"
                          disabled={decideMutation.isPending}
                          onClick={() =>
                            decideMutation.mutate({
                              requestId: r.id,
                              decision: "confirm",
                              notes: notes[r.id]?.trim() || null,
                            })
                          }
                        >
                          Confirm received
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          className="h-8 text-xs"
                          disabled={decideMutation.isPending}
                          onClick={() =>
                            decideMutation.mutate({
                              requestId: r.id,
                              decision: "reject",
                              notes: notes[r.id]?.trim() || null,
                            })
                          }
                        >
                          Reject
                        </Button>
                      </div>
                    </>
                  ) : (
                    <>
                      {r.notes ? (
                        <p className="text-muted-foreground line-clamp-2 text-xs">
                          Notes: {r.notes}
                        </p>
                      ) : null}
                      {r.status === "confirmed" && r.public_token ? (
                        <Button size="sm" variant="outline" asChild className="h-8 w-full text-xs">
                          <a
                            href={`/receipt/${r.public_token}`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <Receipt className="size-3.5" /> Receipt (GST)
                          </a>
                        </Button>
                      ) : null}
                    </>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <RefundsPanel canDecide={isFinanceLead} />
    </AppShell>
  );
}
