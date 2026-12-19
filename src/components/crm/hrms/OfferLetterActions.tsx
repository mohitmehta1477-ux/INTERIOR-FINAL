import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, Loader2, Mail } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { hostingerOps } from '@/lib/crm/hostinger-ops';
import { isHostingerBackend } from '@/lib/crm/backend';
import { deliverFile } from '@/lib/crm/file-download';
import type { OfferLetter } from '@/lib/crm/hrms';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { db } from '@/lib/crm/db';
import { ShareToggle } from './ShareToggle';

export function OfferLetterActions({ offer, manage }: { offer: OfferLetter; manage: boolean }) {
  const [pdf, setPdf] = useState<Blob | null>(null);
  const [failed, setFailed] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [email, setEmail] = useState(offer.candidate_email ?? '');
  const qc = useQueryClient();
  const filename = `Offer-Letter-${offer.candidate_name.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 80) || 'Candidate'}.pdf`;
  useEffect(() => {
    let active = true;
    setPdf(null); setFailed(false);
    if (offer.body) {
      import('@/lib/crm/offer-pdf.mjs').then(({ buildOfferPdf }) => buildOfferPdf(offer.body ?? '')).then((bytes) => {
        if (active) setPdf(new Blob([bytes], { type: 'application/pdf' }));
      }).catch(() => { if (active) setFailed(true); });
    }
    return () => { active = false; };
  }, [offer.body]);
  const send = useMutation({
    mutationFn: async () => {
      if (email.trim() !== offer.candidate_email) {
        await db.updateOffer(offer.id, { candidate_email: email.trim() });
        await qc.invalidateQueries({ queryKey: ['offers'] });
      }
      return hostingerOps.sendOfferEmail({ data: { id: offer.id } });
    },
    onSuccess: (result) => { toast.success(result.alreadySent ? 'This offer letter has already been emailed' : 'Offer letter queued for email delivery'); setConfirm(false); },
    onError: (e: Error) => toast.error(e.message),
  });
  return <>
    <Button size="sm" variant="outline" disabled={!pdf} title={failed ? 'PDF could not be prepared. Open Print instead.' : undefined} onClick={() => { if (pdf) void deliverFile(pdf, filename).catch(() => toast.error('Download failed. Please try again.')); }}>
      {!pdf && !failed && offer.body ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} Download PDF
    </Button>
    {manage && isHostingerBackend ? <Button size="sm" disabled={!offer.body} onClick={() => { setEmail(offer.candidate_email ?? ''); setConfirm(true); }}><Mail className="size-4" /> Send by email</Button> : null}
    {manage && isHostingerBackend ? <ShareToggle kind="offer" id={offer.id} shared={!!offer.shared_with_employee} /> : null}
    <Dialog open={confirm} onOpenChange={(open) => { if (!send.isPending) setConfirm(open); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Email offer letter</DialogTitle></DialogHeader>
        <div className="space-y-2 text-sm">
          <p className="font-medium">{offer.candidate_name}</p>
          <Label htmlFor={`offer-email-${offer.id}`}>Candidate email</Label>
          <Input id={`offer-email-${offer.id}`} type="email" value={email} disabled={send.isPending} onChange={(e) => setEmail(e.target.value)} />
          <p>Attachment: {filename}</p>
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={send.isPending} onClick={() => setConfirm(false)}>Cancel</Button>
          <Button disabled={!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || send.isPending} onClick={() => send.mutate()}>{send.isPending ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />} {send.isPending ? 'Sending…' : 'Send offer letter'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}