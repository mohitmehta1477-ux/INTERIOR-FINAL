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
import { ACTIVITY_TYPES, type ActivityInput, type ActivityType } from "@/lib/crm/types";
import { oneOf } from "@/lib/checked";
import { ACTIVITY_TYPE_VALUES } from "@/lib/crm/row-shapes";

const field =
  "border-border bg-background focus-visible:ring-ring/50 h-10 w-full rounded-md border px-3 text-sm outline-none focus-visible:ring-[3px]";

export function ActivityDialog({
  open,
  onOpenChange,
  leadId,
  leadName,
  leadEmail,
  saving,
  currentFollowUp,
  onSubmit,
  emailAvailable = true,
  emailQueued = false,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  leadId: string | null;
  leadName: string;
  leadEmail?: string | null;
  saving: boolean;
  emailAvailable?: boolean;
  emailQueued?: boolean;
  currentFollowUp?: string | null;
  onSubmit: (
    values: ActivityInput,
    nextFollowUp: string | null,
    notifyClient: boolean,
  ) => void;
}) {
  const [type, setType] = useState<ActivityType>("call");
  const [outcome, setOutcome] = useState("");
  const [notes, setNotes] = useState("");
  const [nextFollowUp, setNextFollowUp] = useState("");
  useEffect(() => {
    if (open) {
      setType("call");
      setOutcome("");
      setNotes("");
      setNextFollowUp((currentFollowUp ?? "").slice(0, 10));
    }
  }, [open, currentFollowUp]);


  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-section">Log activity</DialogTitle>
          <p className="text-muted-foreground text-sm">{leadName}</p>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!leadId || !notes.trim()) return;
            onSubmit(
              {
                lead_id: leadId,
                activity_type: type,
                outcome: outcome || null,
                notes: notes.trim(),
                duration_minutes: null,
              },
              nextFollowUp || null,
              true,
            );

          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="atype">Type</Label>
            <select
              id="atype"
              className={field}
              value={type}
              onChange={(e) => setType(oneOf(ACTIVITY_TYPE_VALUES, e.target.value, type))}
            >
              {ACTIVITY_TYPES.filter((a) =>
                ["call", "whatsapp", "meeting"].includes(a.value),
              ).map((a) => (
                <option key={a.value} value={a.value}>
                  {a.value === "meeting" ? "Google Meet" : a.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="nextfu">Next follow-up date</Label>
            <Input
              id="nextfu"
              type="date"
              value={nextFollowUp}
              onChange={(e) => setNextFollowUp(e.target.value)}
            />
            <p className="text-muted-foreground text-xs">
              Saving this also updates the lead&apos;s next follow-up.
            </p>
            <span className={`mt-1 block text-sm ${!leadEmail ? "text-muted-foreground" : undefined}`}>
              {!emailAvailable ? "Customer email delivery is not available on Hostinger yet." : leadEmail
                ? emailQueued ? `Follow-up email to ${leadEmail} will be queued.` : `Email ${leadEmail} about this follow-up — always sent`
                : "No email on this lead — client won't be notified"}
            </span>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="outcome">Outcome</Label>
            <Input
              id="outcome"
              placeholder="Interested, asked for quote…"
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="anotes">Notes *</Label>
            <Textarea
              id="anotes"
              rows={3}
              required
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !notes.trim()}>
              {saving ? "Saving…" : "Log activity"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
