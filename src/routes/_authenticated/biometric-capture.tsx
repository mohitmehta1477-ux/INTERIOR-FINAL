import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { RotateCcw, Save, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AppShell, useCurrentUser } from "@/components/crm/AppShell";
import { PageHeader } from "@/components/crm/PageHeader";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { isHostingerBackend } from "@/lib/crm/backend";
import { hostingerOps } from "@/lib/crm/hostinger-ops";

export const Route = createFileRoute("/_authenticated/biometric-capture")({
  head: () => ({
    meta: [
      { title: "Biometric capture — Interior Home Expert CRM" },
      { name: "description", content: "Raw requests and source-network controls for the biometric attendance machine." },
      { property: "og:title", content: "Biometric capture — Interior Home Expert CRM" },
      { property: "og:description", content: "Super Admin controls and raw biometric device request capture." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: BiometricCapturePage,
});

type Capture = {
  id: string; receivedAt: string; method: string; path: string; remoteIp: string | null;
  headers: Record<string, string>; bodyText: string | null; bodyBase64: string | null; bodyBytes: number;
};
type Security = { allowedCidrs: string[]; attendanceEnabled: false; deviceAuthentication: "not-verified" };
type CaptureResponse = { captures: Capture[]; security: Security };

function BiometricCapturePage() {
  const me = useCurrentUser();
  const allowed = isHostingerBackend && (me.data?.isSuperAdmin ?? false);
  const qc = useQueryClient();
  const [cidrDraft, setCidrDraft] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["biometric-captures"],
    queryFn: async () => hostingerOps.getBiometricCaptures<CaptureResponse>(),
    enabled: allowed,
    refetchInterval: 15000,
  });
  const save = useMutation({
    mutationFn: (allowedCidrs: string[]) => hostingerOps.saveBiometricSecurity({ data: { allowedCidrs } }),
    onSuccess: async () => {
      setCidrDraft(null);
      await qc.invalidateQueries({ queryKey: ["biometric-captures"] });
      toast.success("Biometric source-network settings saved.");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (!allowed) {
    return (
      <AppShell>
        <PageHeader eyebrow="Attendance machine" title="Biometric capture" subtitle="This screen is for the Super Admin on the Hostinger deployment." />
      </AppShell>
    );
  }
  const rows = q.data?.captures ?? [];
  const cidrValue = cidrDraft ?? q.data?.security.allowedCidrs.join("\n") ?? "";
  return (
    <AppShell>
      <PageHeader
        eyebrow="Attendance machine"
        title="Biometric capture"
        subtitle={q.isLoading ? "Loading…" : rows.length === 0 ? "No request from the machine has arrived yet. The machine is not shown as connected until one does." : `${rows.length} newest requests received from the machine.`}
      />

      <section className="panel mt-4 max-w-3xl space-y-4 p-4">
        <div className="flex items-start gap-3">
          <ShieldCheck className="text-primary mt-1 size-5" />
          <div>
            <h2 className="font-semibold">Capture access</h2>
            <p className="text-muted-foreground mt-1 text-sm">Changes apply on the next device request without redeployment. Enter one public IP or CIDR range per line. An empty list allows any network, but signed bridge authentication remains mandatory.</p>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="biometric-cidrs">Allowed source IPs / CIDR ranges</Label>
          <Textarea
            id="biometric-cidrs"
            value={cidrValue}
            onChange={(event) => setCidrDraft(event.target.value)}
            placeholder="203.0.113.25/32"
            rows={3}
            spellCheck={false}
          />
        </div>
        <div className="text-muted-foreground space-y-1 text-sm">
          <p>Production attendance: <strong>Disabled</strong> until secure device communication is verified.</p>
          <p>Device-specific authentication: <strong>Not enabled</strong>; the CP PLUS protocol has not been verified.</p>
        </div>
        <Button
          disabled={save.isPending || q.isLoading}
          onClick={() => save.mutate(cidrValue.split("\n").map((value) => value.trim()).filter(Boolean))}
        >
          <Save className="size-4" /> {save.isPending ? "Saving…" : "Save access settings"}
        </Button>
      </section>

      <div className="mt-4">
        <Button variant="outline" size="sm" onClick={() => void q.refetch()}><RotateCcw className="size-4" /> Refresh</Button>
      </div>
      {q.error && <p className="text-destructive mt-6 text-sm">{(q.error).message}</p>}
      <div className="mt-6 space-y-4">
        {rows.map((r) => (
          <section key={r.id} className="panel min-w-0 p-4 text-sm">
            <p className="font-medium break-all">{r.method} {r.path}</p>
            <p className="text-muted-foreground mt-1">{new Date(r.receivedAt.replace(" ", "T") + "Z").toLocaleString()} · from {r.remoteIp ?? "—"} · {r.bodyBytes} bytes</p>
            <pre className="bg-muted mt-3 max-h-48 overflow-auto rounded p-2 text-xs whitespace-pre-wrap break-all">{JSON.stringify(r.headers, null, 2)}</pre>
            <pre className="bg-muted mt-2 max-h-64 overflow-auto rounded p-2 text-xs whitespace-pre-wrap break-all">{r.bodyText ?? (r.bodyBase64 ? `base64: ${r.bodyBase64}` : "(empty body)")}</pre>
          </section>
        ))}
      </div>
    </AppShell>
  );
}
