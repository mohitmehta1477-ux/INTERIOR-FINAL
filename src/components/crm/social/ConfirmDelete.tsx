import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/** A delete button that asks once more before it acts, so a slip of the finger removes nothing. */
export function ConfirmDelete({ label, question, busy, onConfirm }: { label: string; question: string; busy: boolean; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button type="button" variant="outline" size="sm" aria-label={label} onClick={() => setAsking(true)}>
        <Trash2 className="size-4" />
        Delete
      </Button>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-sm">
      {question}
      <Button type="button" variant="destructive" size="sm" disabled={busy} onClick={() => { setAsking(false); onConfirm(); }}>Yes, delete</Button>
      <Button type="button" variant="outline" size="sm" onClick={() => setAsking(false)}>Keep</Button>
    </span>
  );
}
