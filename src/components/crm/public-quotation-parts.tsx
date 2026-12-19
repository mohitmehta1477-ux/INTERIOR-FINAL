export const inr = (n: number) =>
  "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n || 0);

export const fmtDate = (at: string | null | undefined) =>
  at ? new Date(at).toLocaleDateString("en-IN", { day: "2-digit", month: "2-digit", year: "numeric" }) : "—";

export function PublicShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-secondary px-3 py-5 font-[Arial,sans-serif] [&_h1]:font-[Arial,sans-serif] [&_h2]:font-[Arial,sans-serif] [&_h3]:font-[Arial,sans-serif] sm:px-6 sm:py-10">
      <div className="mx-auto max-w-4xl">{children}</div>
    </main>
  );
}

export const STATUS_LABEL: Record<string, string> = {
  sent: "Awaiting your decision",
  approved: "Approved",
  denied: "Changes requested",
  paid: "Advance received",
};

export const REQUEST_STATUS: Record<string, string> = {
  pending: "Our finance team will verify it shortly.",
  assigned: "A finance team member is verifying it right now.",
  confirmed: "Payment confirmed — your project is live.",
  rejected: "We could not verify this payment.",
};

export function StatusPill({ status }: { status: string }) {
  return (
    <span className="pill pill-active">{STATUS_LABEL[status] ?? status}</span>
  );
}
