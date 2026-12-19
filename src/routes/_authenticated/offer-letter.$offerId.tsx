import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Printer } from "lucide-react";

import { OfferLetterDocument } from "@/components/crm/hrms/OfferLetterhead";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/crm/db";
import { OfferLetterActions } from '@/components/crm/hrms/OfferLetterActions';
import { useCurrentUser } from '@/components/crm/AppShell';

export const Route = createFileRoute("/_authenticated/offer-letter/$offerId")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Offer letter — Interior Home Expert CRM" },
      {
        name: "description",
        content: "Printable offer letter on the company letterhead.",
      },
      { name: "robots", content: "noindex" },
      {
        property: "og:title",
        content: "Offer letter — Interior Home Expert CRM",
      },
      {
        property: "og:description",
        content: "Printable offer letter on the company letterhead.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: OfferLetterPrintPage,
});

function OfferLetterPrintPage() {
  const { offerId } = Route.useParams();
  const offers = useQuery({ queryKey: ["offers"], queryFn: () => db.listOffers() });
  const offer = (offers.data ?? []).find((o) => o.id === offerId);
  const me = useCurrentUser();

  if (offers.isLoading) {
    return (
      <main className="p-10 text-sm text-muted-foreground">Preparing document…</main>
    );
  }
  if (!offer?.body) {
    return (
      <main className="p-10 text-sm">
        This offer letter has no letter body yet.
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-muted/40 py-6 print:bg-card print:py-0">
      <div className="mx-auto mb-4 flex w-full max-w-[210mm] flex-wrap items-center justify-between gap-3 px-2 print:hidden">
        <Link
          to="/hrms"
          className="text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
        >
          Back to offer letters
        </Link>
        <div className="flex flex-wrap gap-2">
          <OfferLetterActions offer={offer} manage={me.data?.isHr ?? false} />
          <Button size="sm" variant="outline" onClick={() => window.print()}>
            <Printer className="size-4" /> Print
          </Button>
        </div>
      </div>
      <OfferLetterDocument body={offer.body} />
    </main>
  );
}
