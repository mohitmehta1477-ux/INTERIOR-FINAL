import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { db } from "@/lib/crm/db";
import { field } from "./shared";

export function ServicesTab() {
  const qc = useQueryClient();
  const services = useQuery({ queryKey: ["services"], queryFn: () => db.listServices() });
  const departments = useQuery({
    queryKey: ["departments"],
    queryFn: () => db.listDepartments(),
  });
  const blank = { name: "", department_id: "", default_amount: "" };
  const [form, setForm] = useState(blank);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["services"] });

  const saveMutation = useMutation({
    mutationFn: () =>
      db.saveService({
        name: form.name.trim(),
        department_id: form.department_id || null,
        default_amount: Number(form.default_amount) || 0,
        is_active: true,
      }),
    onSuccess: () => {
      void invalidate();
      setForm(blank);
      toast.success("Service saved");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const toggleMutation = useMutation({
    mutationFn: (s: { id: string; name: string; department_id: string | null; default_amount: number; is_active: boolean }) =>
      db.saveService({ ...s, is_active: !s.is_active }),
    onSuccess: invalidate,
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => db.deleteService(id),
    onSuccess: () => {
      void invalidate();
      toast.success("Service removed");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const depts = departments.data ?? [];
  const teamOf = (id: string | null) =>
    depts.find((d) => d.id === id)?.name ?? "Unassigned team";

  return (
    <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
      <form
        className="panel space-y-4 p-6"
        onSubmit={(e) => {
          e.preventDefault();
          saveMutation.mutate();
        }}
      >
        <h2 className="text-section">Add a service</h2>
        <p className="text-muted-foreground text-sm">
          Each service belongs to a team — quotations auto-assign the project to it.
        </p>
        <div className="space-y-1.5">
          <Label htmlFor="svc-name">Service name</Label>
          <Input
            id="svc-name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="svc-team">Team</Label>
          <select
            id="svc-team"
            className={field}
            value={form.department_id}
            onChange={(e) => setForm({ ...form, department_id: e.target.value })}
          >
            <option value="">Unassigned</option>
            {depts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="svc-amount">Default amount (₹)</Label>
          <Input
            id="svc-amount"
            type="number"
            min={0}
            value={form.default_amount}
            onChange={(e) => setForm({ ...form, default_amount: e.target.value })}
          />
        </div>
        <Button type="submit" disabled={saveMutation.isPending}>
          {saveMutation.isPending ? "Saving…" : "Add service"}
        </Button>
      </form>

      <div className="space-y-3">
        {(services.data ?? []).length === 0 && (
          <p className="text-muted-foreground text-sm">No services yet.</p>
        )}
        {(services.data ?? []).map((s) => (
          <article
            key={s.id}
            className="panel flex flex-wrap items-center justify-between gap-3 p-5"
          >
            <div>
              <h3 className="text-base font-semibold">{s.name}</h3>
              <p className="text-muted-foreground mt-1 text-sm">
                {teamOf(s.department_id)} · ₹
                {new Intl.NumberFormat("en-IN").format(s.default_amount)}
                {s.is_active ? "" : " · inactive"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => toggleMutation.mutate(s)}>
                {s.is_active ? "Deactivate" : "Activate"}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Delete ${s.name}`}
                onClick={() => deleteMutation.mutate(s.id)}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
