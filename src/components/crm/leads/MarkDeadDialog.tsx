import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { type Lead } from "@/lib/crm/types";

/** Asks for the reason before a lead is frozen as dead. */
export function MarkDeadDialog({
  lead, reason, pending, onReasonChange, onClose, onConfirm,
}: {
  lead: Lead | null;
  reason: string;
  pending: boolean;
  onReasonChange: (reason: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
  <Dialog
    open={lead !== null}
    onOpenChange={(v) => {
      if (!v) onClose();
    }}
  >
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle className="text-section">
          Mark “{lead?.name}” as dead?
        </DialogTitle>
      </DialogHeader>
      <p className="text-muted-foreground text-sm">
        A dead lead is frozen — no more work can be done on it. Please give
        the reason so the team knows why it was closed.
      </p>
      <div className="space-y-1.5">
        <Textarea
          rows={3}
          placeholder="Reason (required) — e.g. budget too low, went with another vendor…"
          value={reason}
          onChange={(e) => onReasonChange(e.target.value)}
        />
      </div>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={pending || reason.trim().length === 0}
          onClick={onConfirm}
        >
          {pending ? "Saving…" : "Mark dead"}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
  );
}
