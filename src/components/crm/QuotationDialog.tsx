import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { isHostingerBackend } from '@/lib/crm/backend';
import { useQuotationForm, type QuotationDialogProps } from "@/components/crm/quotation-dialog/use-quotation-form";
import { LeadDetailsSection, AreaLineSection, SpecialRequirementSection, GstSection, DiscountSection } from "@/components/crm/quotation-dialog/sections-top";
import { ManualLinesSection } from "@/components/crm/quotation-dialog/sections-lines";
import { TotalsSection, PaymentSection, NotesSection, PreviewSection } from "@/components/crm/quotation-dialog/sections-payment";
export type { QuotationFormValues, QuotationLead, ReviseSource } from "@/components/crm/quotation-dialog/shared";

/** The quotation form: create a new quotation for a lead or revise an earlier one. */
export function QuotationDialog(props: QuotationDialogProps) {
  const form = useQuotationForm(props);
  const { open, onOpenChange, lead, revise, saving, isRevision, submit, blocked, missing, preview, setPreview } = form;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="text-section">
            {revise
              ? `Revise quotation — v${revise.version + 1}`
              : "Create quotation"}
          </DialogTitle>
          <p className="text-muted-foreground text-sm">
            {lead?.name}
            {revise ? ` · revising ${revise.quote_number}` : ""}
          </p>
        </DialogHeader>

        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            submit(isHostingerBackend ? 'draft' : 'send');
          }}
        >
          <LeadDetailsSection form={form} />
          <AreaLineSection form={form} />
          <ManualLinesSection form={form} />
          <SpecialRequirementSection form={form} />
          <GstSection form={form} />
          <DiscountSection form={form} />
          <TotalsSection form={form} />
          <PaymentSection form={form} />
          <NotesSection form={form} />
          <PreviewSection form={form} />
          {missing.length > 0 && (
            <div role="status" aria-label="Needed before saving" className="border-border bg-secondary/40 rounded-lg border p-3 text-sm">
              <p className="font-medium">Before you can save:</p>
              <ul className="text-muted-foreground mt-1 list-disc pl-5">
                {missing.map((item) => (
                  <li key={item.focus}>{item.message}</li>
                ))}
              </ul>
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setPreview((v) => !v)}
            >
              {preview ? "Hide preview" : "Preview"}
            </Button>
            <Button
              type="button"
              variant={isHostingerBackend ? "default" : "outline"}
              disabled={blocked}
              onClick={() => submit("draft")}
            >
              {saving ? "Saving…" : isRevision ? "Save revision" : "Save draft"}
            </Button>
            {!isHostingerBackend && <Button type="submit" disabled={blocked}>
              {saving
                ? "Sending…"
                : isRevision
                  ? "Send revision"
                  : "Send to customer"}
            </Button>}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
