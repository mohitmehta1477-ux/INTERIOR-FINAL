import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getPaymentLink, submitPaymentLinkProof } from "@/lib/payment-links.functions";
import { isHostingerBackend } from '@/lib/crm/backend';
import { hostingerPublicPayment } from '@/lib/crm/hostinger-public-payment';
import { toText } from "@/lib/checked";

export const Route = createFileRoute("/pay/$token")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Pay securely — Interior Home Expert" },
      {
        name: "description",
        content:
          "Pay your project instalment by UPI or bank transfer and upload the payment screenshot for verification.",
      },
      { property: "og:title", content: "Pay securely — Interior Home Expert" },
      {
        property: "og:description",
        content: "Your secure payment page for your interior project instalment.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PayPage,
});

const inr = (n: number) =>
  "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n || 0);

function readFileAsBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(toText(reader.result)));
    reader.addEventListener("error", () => reject(new Error("Could not read that file.")));
    reader.readAsDataURL(file);
  });
}

function PayPage() {
  const { token } = Route.useParams();
  const qc = useQueryClient();
  const load = useServerFn(getPaymentLink);
  const submit = useServerFn(submitPaymentLinkProof);

  const [method, setMethod] = useState<"online" | "cash">("online");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);

  const query = useQuery({
    queryKey: ["payment-link", token],
    queryFn: () => isHostingerBackend ? hostingerPublicPayment<Awaited<ReturnType<typeof load>>>('read',{ token }) : load({ data: { token } }),
  });

  const mutation = useMutation({
    mutationFn: async () => {
      let proof: { base64: string; contentType: string; fileName?: string } | null = null;
      if (file) {
        proof = {
          base64: await readFileAsBase64(file),
          contentType: file.type || "image/jpeg",
          fileName: file.name,
        };
      }
      if (isHostingerBackend) return hostingerPublicPayment('submit',{ token,method,note:note.trim() || null,proof });
      return submit({
        data: { token, method, note: note.trim() || null, proof },
      });
    },
    onSuccess: () => {
      setFile(null);
      setNote("");
      toast.success("Thank you — our finance team will verify and confirm it shortly.");
      void qc.invalidateQueries({ queryKey: ["payment-link", token] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const data = query.data;

  return (
    <main className="bg-background min-h-screen px-4 py-10">
      <div className="mx-auto w-full max-w-lg">
        {query.isLoading && <p className="loading-state text-muted-foreground text-sm">Loading…</p>}
        {query.error && <p role="alert" className="text-destructive text-sm">{query.error.message}</p>}

        {!query.isLoading && !data && (
          <div className="border-border rounded-xl border p-6 text-center">
            <h1 className="text-lg font-semibold">This payment link is not valid</h1>
            <p className="text-muted-foreground mt-2 text-sm">
              Please ask your project manager to send a fresh link.
            </p>
          </div>
        )}

        {data && (
          <div className="border-border bg-card rounded-xl border p-6">
            <p className="eyebrow">Payment request</p>
            <h1 className="mt-1 text-2xl font-semibold">{inr(data.amount)}</h1>
            <p className="text-muted-foreground mt-1 text-sm">
              {data.projectName ? `${data.projectName} · ` : ""}
              Hi {data.customerName || "there"}, here is the amount due.
            </p>
            {data.customerNote && (
              <p className="text-muted-foreground mt-2 text-sm">{data.customerNote}</p>
            )}

            {data.status === "confirmed" ? (
              <div className="mt-5 space-y-3">
                <p className="bg-secondary text-secondary-foreground rounded-lg px-4 py-3 text-sm">
                  This payment is confirmed. Thank you!
                </p>
                <Button asChild variant="outline">
                  <a href={`/receipt/${token}`} target="_blank" rel="noreferrer">
                    View / download receipt
                  </a>
                </Button>
              </div>
            ) : (
              <>
                <div className="border-border mt-5 border-t pt-4">
                  <p className="eyebrow">Pay by UPI</p>
                  {data.upiId && (
                    <p className="mt-1 text-sm">
                      UPI ID: <span className="font-medium">{data.upiId}</span>
                    </p>
                  )}
                  {data.qrUrl && (
                    <img
                      src={data.qrUrl}
                      alt="UPI QR code to scan and pay"
                      className="mt-3 size-48 rounded-lg border object-contain"
                    />
                  )}
                  {data.instructions && (
                    <p className="text-muted-foreground mt-2 text-sm">{data.instructions}</p>
                  )}
                  {!data.upiId && !data.qrUrl && (
                    <p className="text-muted-foreground mt-1 text-sm">
                      Your project manager will share the payment details with you.
                    </p>
                  )}
                </div>

                <form
                  className="border-border mt-5 space-y-3 border-t pt-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (method === "online" && !file) {
                      toast.error("Please attach the payment screenshot.");
                      return;
                    }
                    mutation.mutate();
                  }}
                >
                  <p className="eyebrow">Confirm your payment</p>
                  <div>
                    <Label htmlFor="pay-method" className="text-xs">
                      How did you pay?
                    </Label>
                    <select
                      id="pay-method"
                      className="bg-card h-10 w-full rounded-lg border px-3 text-sm"
                      value={method}
                      onChange={(e) => setMethod(e.target.value === "cash" ? "cash" : "online")}
                    >
                      <option value="online">Online / UPI (upload screenshot)</option>
                      <option value="cash">Cash handed over</option>
                    </select>
                  </div>

                  {method === "online" && (
                    <div>
                      <Label htmlFor="pay-proof" className="text-xs">
                        Payment screenshot
                      </Label>
                      <Input
                        id="pay-proof"
                        type="file"
                        accept="image/*,application/pdf"
                        onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                      />
                    </div>
                  )}

                  <Textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Reference number or a note (optional)"
                    rows={3}
                  />

                  <Button type="submit" disabled={mutation.isPending || (method === "online" && !file)}>
                    {mutation.isPending ? "Sending…" : "I have paid"}
                  </Button>

                  {data.hasProof && (
                    <p className="text-muted-foreground text-xs">
                      We already have your payment details — finance is verifying them.
                    </p>
                  )}
                </form>
              </>
            )}

            {data.financeNote && (
              <p className="text-muted-foreground mt-4 text-xs">
                Finance note: {data.financeNote}
              </p>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
