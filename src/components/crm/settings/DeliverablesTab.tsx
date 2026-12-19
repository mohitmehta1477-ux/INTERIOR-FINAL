import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { hostingerOps, useCrmFn } from "@/lib/crm/hostinger-ops";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getQuotationSettings, saveServiceDeliverables } from "@/lib/company-settings.functions";
import { deliverablesFor } from "@/lib/service-deliverables";
import { TERM_SERVICES } from "@/lib/service-terms";

export function DeliverablesTab() {
  const qc = useQueryClient();
  const load = useCrmFn(getQuotationSettings, hostingerOps.getQuotationSettings);
  const save = useCrmFn(saveServiceDeliverables, hostingerOps.saveServiceDeliverables);
  const settings = useQuery({ queryKey: ["quotation-settings"], queryFn: () => load({}) });
  const [service, setService] = useState<string>(TERM_SERVICES[0]!);
  const [newItem, setNewItem] = useState("");

  const list = deliverablesFor(service, settings.data?.serviceDeliverables);

  const mutation = useMutation({
    mutationFn: (items: string[] | null) => save({ data: { service, items } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["quotation-settings"] });
      void qc.invalidateQueries({ queryKey: ["quotation-company"] });
      toast.success(`${service} deliverables saved.`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!settings.data) return <p className="loading-state text-muted-foreground text-sm">Loading…</p>;

  const add = () => {
    const v = newItem.trim();
    if (!v) return;
    mutation.mutate([...list, v]);
    setNewItem("");
  };

  return (
    <section className="panel space-y-5 p-6">
      <div>
        <p className="eyebrow">Per service</p>
        <h2 className="mt-1 text-section">Deliverables by service</h2>
        <p className="text-muted-foreground mt-2 text-sm">
          These show automatically on every quotation, customer link and PDF for that service.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {TERM_SERVICES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setService(s)}
            className={service === s ? "pill pill-active" : "pill"}
          >
            {s} ({deliverablesFor(s, settings.data.serviceDeliverables).length})
          </button>
        ))}
      </div>

      <ol className="space-y-2">
        {list.length === 0 && (
          <p className="text-muted-foreground text-sm">No deliverables for {service} yet.</p>
        )}
        {list.map((d, i) => (
          <li key={`${d}-${i}`} className="flex items-center justify-between gap-3 rounded-md border p-3 text-sm">
            <span>
              {i + 1}. {d}
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Delete ${d}`}
              disabled={mutation.isPending}
              onClick={() => mutation.mutate(list.filter((_, j) => j !== i))}
            >
              <Trash2 className="size-4" />
            </Button>
          </li>
        ))}
      </ol>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <Input
          value={newItem}
          placeholder={`Add a deliverable to ${service}`}
          onChange={(e) => setNewItem(e.target.value)}
        />
        <Button type="submit" disabled={mutation.isPending || !newItem.trim()}>
          <Plus className="size-4" /> Add
        </Button>
      </form>

      <Button variant="outline" size="sm" disabled={mutation.isPending} onClick={() => mutation.mutate(null)}>
        Reset to default list
      </Button>
    </section>
  );
}
