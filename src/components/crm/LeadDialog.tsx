import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { isHostingerBackend } from "@/lib/crm/backend";
import {
  SELECTABLE_STATUSES,
  PROJECT_TYPES,
  type Employee,
  type Lead,
  type LeadInput,
} from "@/lib/crm/types";
import { oneOf } from "@/lib/checked";
import { LEAD_STATUS_VALUES, PROJECT_TYPE_VALUES } from "@/lib/crm/row-shapes";

const empty: LeadInput = {
  name: "",
  phone: "",
  email: "",
  city: "",
  project_type: "modular_kitchen",
  budget: null,
  area_sqft: null,
  status: "follow_up",
  source: "",
  notes: "",
  next_follow_up: null,
};

const field =
  "border-border bg-background focus-visible:ring-ring/50 h-10 w-full rounded-md border px-3 text-sm outline-none focus-visible:ring-[3px]";

export function LeadDialog({
  open,
  onOpenChange,
  lead,
  saving,
  onSubmit,
  team,
  canAssign,
  currentUserId,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  lead: Lead | null;
  saving: boolean;
  onSubmit: (values: LeadInput) => void;
  team: Employee[];
  canAssign: boolean;
  currentUserId: string;
}) {
  const [values, setValues] = useState<LeadInput>(empty);

  useEffect(() => {
    if (!open) return;
    setValues(
      lead
        ? {
            name: lead.name,
            phone: lead.phone ?? "",
            email: lead.email ?? "",
            city: lead.city ?? "",
            project_type: lead.project_type,
            budget: lead.budget,
            status: lead.status,
            source: lead.source ?? "",
            notes: lead.notes ?? "",
            next_follow_up: lead.next_follow_up,
            area_sqft: lead.area_sqft ?? null,
            assigned_to: lead.assigned_to,
          }
        : { ...empty, assigned_to: currentUserId },
    );
  }, [open, lead, currentUserId]);

  const set = <K extends keyof LeadInput>(key: K, v: LeadInput[K]) =>
    setValues((prev) => ({ ...prev, [key]: v }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-section">
            {lead ? "Edit lead" : "New lead"}
          </DialogTitle>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit(values);
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="name">Client name</Label>
            <Input
              id="name"
              required
              value={values.name}
              onChange={(e) => set("name", e.target.value)}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="phone">Phone</Label>
              <Input
                id="phone"
                value={values.phone ?? ""}
                onChange={(e) => set("phone", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                value={values.email ?? ""}
                onChange={(e) => set("email", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="city">City</Label>
              <Input
                id="city"
                value={values.city ?? ""}
                onChange={(e) => set("city", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="budget">Budget (₹)</Label>
              <Input
                id="budget"
                type="number"
                min="0"
                value={values.budget ?? ""}
                onChange={(e) =>
                  set("budget", e.target.value === "" ? null : Number(e.target.value))
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="area">Area (sq. ft.)</Label>
              <Input
                id="area"
                type="number"
                min="0"
                value={values.area_sqft ?? ""}
                onChange={(e) =>
                  set("area_sqft", e.target.value === "" ? null : Number(e.target.value))
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="project_type">Project type</Label>
              <select
                id="project_type"
                className={field}
                value={values.project_type}
                onChange={(e) => set("project_type", oneOf(PROJECT_TYPE_VALUES, e.target.value, values.project_type))}
              >
                {PROJECT_TYPES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="status">Stage</Label>
              <select
                id="status"
                className={field}
                disabled={lead?.status === "qualified"}
                value={values.status}
                onChange={(e) => set("status", oneOf(LEAD_STATUS_VALUES, e.target.value, values.status))}
              >
                {SELECTABLE_STATUSES.filter((s) => !isHostingerBackend || s.value !== "lost").map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="source">Source</Label>
              <Input
                id="source"
                placeholder="Instagram, referral…"
                value={values.source ?? ""}
                onChange={(e) => set("source", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="follow">Next follow-up</Label>
              <Input
                id="follow"
                type="date"
                value={values.next_follow_up ?? ""}
                onChange={(e) => set("next_follow_up", e.target.value || null)}
              />
            </div>
          </div>

          {canAssign && team.length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="assigned">Assigned to</Label>
              <select
                id="assigned"
                className={field}
                value={values.assigned_to ?? currentUserId}
                onChange={(e) => set("assigned_to", e.target.value)}
              >
                {team.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.full_name || "Unnamed"}
                    {t.id === currentUserId ? " (me)" : ""}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="notes">Notes</Label>
            <Textarea
              id="notes"
              rows={3}
              value={values.notes ?? ""}
              onChange={(e) => set("notes", e.target.value)}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : lead ? "Save changes" : "Add lead"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
