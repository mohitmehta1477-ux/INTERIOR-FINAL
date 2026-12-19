import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { hostingerOps, useCrmFn } from "@/lib/crm/hostinger-ops";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getQuotationSettings, saveServiceTerms } from "@/lib/company-settings.functions";
import { TERM_SECTIONS } from "@/lib/service-terms";

export function ServiceTermsTab() {
  const qc = useQueryClient();
  const load = useCrmFn(getQuotationSettings, hostingerOps.getQuotationSettings);
  const save = useCrmFn(saveServiceTerms, hostingerOps.saveServiceTerms);
  const settings = useQuery({ queryKey: ["quotation-settings"], queryFn: () => load({}) });
  const [service, setService] = useState<string>(TERM_SECTIONS[0]!);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const stored = settings.data?.serviceTerms?.[service] ?? [];
  const text = drafts[service] ?? stored.join("\n");

  const mutation = useMutation({
    mutationFn: () =>
      save({
        data: {
          service,
          terms: text.split("\n").map((t) => t.trim()).filter(Boolean),
        },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["quotation-settings"] });
      setDrafts((d) => {
        const n = { ...d };
        delete n[service];
        return n;
      });
      toast.success(`${service} terms saved.`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!settings.data) return <p className="loading-state text-muted-foreground text-sm">Loading…</p>;

  return (
    <section className="panel space-y-5 p-6">
      <div>
        <p className="eyebrow">Per service</p>
        <h2 className="mt-1 text-section">Terms &amp; conditions by service</h2>
        <p className="text-muted-foreground mt-2 text-sm">
          Each service's quotation and invoice shows its own terms. If a service is left empty, the
          general terms from Company details are used.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {TERM_SECTIONS.map((s) => {
          const count = settings.data.serviceTerms?.[s]?.length ?? 0;
          return (
            <button
              key={s}
              type="button"
              onClick={() => setService(s)}
              className={service === s ? "pill pill-active" : "pill"}
            >
              {s} {count ? `(${count})` : ""}
            </button>
          );
        })}
      </div>

      <div className="space-y-2">
        <Label htmlFor="svc-terms">{service} — terms (one per line)</Label>
        <Textarea
          id="svc-terms"
          rows={12}
          value={text}
          placeholder="Leave empty to use the general company terms"
          onChange={(e) => setDrafts((d) => ({ ...d, [service]: e.target.value }))}
        />
      </div>

      <Button disabled={mutation.isPending} onClick={() => mutation.mutate()}>
        {mutation.isPending ? "Saving…" : `Save ${service} terms`}
      </Button>
    </section>
  );
}
