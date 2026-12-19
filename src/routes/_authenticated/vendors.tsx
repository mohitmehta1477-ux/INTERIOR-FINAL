import { createFileRoute } from "@tanstack/react-router";
import { AppShell, useCurrentUser } from "@/components/crm/AppShell";
import { VendorOpportunities } from "@/components/crm/VendorOpportunities";
import { isHostingerBackend } from "@/lib/crm/backend";
import { HostingerVendorAdmin, HostingerVendorOpportunities } from "@/components/crm/HostingerVendors";
export const Route = createFileRoute("/_authenticated/vendors")({
  head: () => ({ meta: [
    { title: "Vendor quotations — Interior Home Expert CRM" },
    { name: "description", content: "Pincode-matched execution quotations and your submitted vendor rates." },
    { property: "og:title", content: "Vendor quotations — Interior Home Expert CRM" },
    { property: "og:description", content: "View matching execution work and submit your item rates." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }), component: VendorsPage,
});
function VendorsPage() {
  const me = useCurrentUser();
  if (isHostingerBackend) return <AppShell><h1 className="text-2xl font-semibold">Vendors</h1>{me.isPending ? <p className="loading-state text-muted-foreground mt-6 text-sm">Loading…</p> : me.data?.roles.includes("super_admin") ? <HostingerVendorAdmin /> : me.data?.roles.includes("vendor") ? <HostingerVendorOpportunities /> : <p className="text-muted-foreground mt-6 text-sm">This desk is for vendor accounts.</p>}</AppShell>;
  return <AppShell><h1 className="text-2xl font-semibold">Vendor quotations</h1>{me.isPending ? <p className="loading-state text-muted-foreground mt-6 text-sm">Loading…</p> : me.data?.roles.includes("vendor") ? <VendorOpportunities /> : <p className="text-muted-foreground mt-6 text-sm">This desk is for vendor accounts.</p>}</AppShell>;
}