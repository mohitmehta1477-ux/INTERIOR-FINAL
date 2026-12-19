import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ImagePlus, Upload } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getPaymentSettings, savePaymentSettings } from "@/lib/finance.functions";
import { hostingerOps, useCrmFn } from "@/lib/crm/hostinger-ops";
import { field } from "./shared";
import { toText } from "@/lib/checked";

export function PaymentsTab() {
  const qc = useQueryClient();
  const load = useCrmFn(getPaymentSettings, hostingerOps.getPaymentSettings);
  const save = useCrmFn(savePaymentSettings, hostingerOps.savePaymentSettings);

  const settings = useQuery({ queryKey: ["payment-settings"], queryFn: () => load({}) });

  const [upiId, setUpiId] = useState<string | null>(null);
  const [instructions, setInstructions] = useState<string | null>(null);
  const [qr, setQr] = useState<{ base64: string; contentType: string } | null>(null);

  const upiValue = upiId ?? settings.data?.upiId ?? "";
  const instructionsValue = instructions ?? settings.data?.instructions ?? "";

  const saveMutation = useMutation({
    mutationFn: () =>
      save({
        data: {
          upiId: upiValue.trim() || null,
          instructions: instructionsValue.trim() || null,
          qr,
        },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["payment-settings"] });
      setQr(null);
      toast.success("Payment details saved.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function onFile(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.addEventListener("load", () =>
      setQr({ base64: toText(reader.result), contentType: file.type || "image/png" }),
    );
    reader.readAsDataURL(file);
  }

  return (
    <section className="panel max-w-2xl space-y-6 p-6">
      <div>
        <p className="eyebrow">Shown after quotation approval</p>
        <h2 className="mt-1 text-section">Upload payment QR</h2>
        <p className="text-muted-foreground mt-2 text-sm">
          This QR code and UPI id are shown to the customer whenever they choose
          <strong> Pay online</strong> — on the quotation approval page and on every
          payment link. They scan it, pay, and upload the screenshot for finance to verify.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="upi-id">UPI id</Label>
        <Input
          id="upi-id"
          className={field}
          placeholder="atelier@upi"
          value={upiValue}
          onChange={(e) => setUpiId(e.target.value)}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="upi-instructions">Instructions for the customer</Label>
        <Input
          id="upi-instructions"
          className={field}
          placeholder="Scan, pay the advance and upload the screenshot"
          value={instructionsValue}
          onChange={(e) => setInstructions(e.target.value)}
        />
      </div>

      <div className="space-y-3">
        <Label htmlFor="qr-file">UPI QR code image</Label>
        <input
          id="qr-file"
          type="file"
          accept="image/png,image/jpeg"
          className="sr-only"
          onChange={(e) => onFile(e.target.files?.[0])}
        />
        <label
          htmlFor="qr-file"
          className="border-border bg-secondary/30 hover:border-primary/50 hover:bg-secondary/60 flex min-h-32 cursor-pointer flex-col items-center justify-center gap-3 rounded-lg border border-dashed px-5 py-6 text-center transition-colors"
        >
          <span className="bg-primary/10 text-primary flex size-11 items-center justify-center rounded-full">
            <ImagePlus className="size-5" />
          </span>
          <span>
            <span className="block text-sm font-semibold">Choose QR image</span>
            <span className="text-muted-foreground mt-1 block text-xs">PNG or JPG · square image recommended</span>
          </span>
        </label>
        {(qr?.base64 || settings.data?.qrUrl) && (
          <figure className="hairline mt-3 w-fit rounded-xl border p-3">
            <img
              src={qr?.base64 || settings.data?.qrUrl || ""}
              alt="Payment QR code shown to customers"
              className="max-w-[200px] rounded-lg"
            />
            <figcaption className="text-muted-foreground mt-2 text-xs">
              {qr ? "New QR selected — save it below" : "Current QR shown to customers"}
            </figcaption>
          </figure>
        )}
        {qr && (
          <Button variant="outline" size="sm" onClick={() => setQr(null)}>
            Discard new image
          </Button>
        )}
      </div>

      <Button size="lg" disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
        {saveMutation.isPending ? (
          "Saving…"
        ) : qr ? (
          <><Upload className="size-4" /> Upload QR &amp; save</>
        ) : (
          <><CheckCircle2 className="size-4" /> Save payment details</>
        )}
      </Button>
    </section>
  );
}


/**
 * Super admin controls for everything printed on a quotation: company identity,
 * bank details, rate per sq.ft. and the standard terms.
 */
