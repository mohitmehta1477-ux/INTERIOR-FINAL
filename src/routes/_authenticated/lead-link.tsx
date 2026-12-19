import { createFileRoute } from "@tanstack/react-router";

import { AppShell } from "@/components/crm/AppShell";
import { EnquiryShareCard } from "@/components/crm/EnquiryShareCard";
import { PageHeader } from "@/components/crm/PageHeader";

export const Route = createFileRoute("/_authenticated/lead-link")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Form — Interior Home Expert CRM" },
      {
        name: "description",
        content: "Share the public enquiry form link with clients to collect new leads.",
      },
      { property: "og:title", content: "Form — Interior Home Expert CRM" },
      {
        property: "og:description",
        content: "Share the public enquiry form link with clients to collect new leads.",
      },
    ],
  }),
  component: LeadLinkPage,
});

function LeadLinkPage() {
  return (
    <AppShell>
      <PageHeader
        eyebrow="Lead capture"
        title="Form"
        subtitle="Share this form with clients — every submission arrives on the lead desk."
      />
      <EnquiryShareCard />
    </AppShell>
  );
}
