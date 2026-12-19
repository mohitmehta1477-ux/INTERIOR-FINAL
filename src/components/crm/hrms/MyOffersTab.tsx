import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { db } from '@/lib/crm/db';
import { inr } from '@/lib/crm/hrms';
import { card } from './shared';
import { OfferLetterActions } from './OfferLetterActions';
import { OfferLetterDocument } from './OfferLetterhead';

/** Offer letters HR has shared with the signed-in employee. */
export function MyOffersTab() {
  const offers = useQuery({ queryKey: ['offers', 'mine'], queryFn: () => db.listMyOffers() });
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className={card}>
      <h2 className="text-section">My offer letter</h2>
      <div className="mt-4 space-y-3">
        {(offers.data ?? []).map((o) => (
          <div key={o.id} className="rounded-md border border-border p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-auto font-medium">{o.designation_title || 'Offer letter'} · {inr(o.annual_ctc)}</span>
              <span className="text-muted-foreground text-xs">{o.joining_date ? `Joining ${o.joining_date}` : ''}</span>
              <OfferLetterActions offer={o} manage={false} />
              <Button variant="ghost" size="icon" aria-label="Preview letter" onClick={() => setOpen((v) => (v === o.id ? null : o.id))}><Eye className="size-4" /></Button>
            </div>
            {open === o.id ? <div className="mt-4"><OfferLetterDocument body={o.body ?? ''} preview /></div> : null}
          </div>
        ))}
        {offers.data?.length === 0 ? <p className="text-muted-foreground text-sm">HR has not shared an offer letter with you yet.</p> : null}
        {offers.isError ? <p className="text-destructive text-sm">Could not load your offer letter.</p> : null}
      </div>
    </section>
  );
}
