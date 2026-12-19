import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { AppShell, useCurrentUser } from "@/components/crm/AppShell";
import { PageHeader } from "@/components/crm/PageHeader";
import { CompanyTab } from "@/components/crm/settings/CompanyTab";
import { PaymentsTab } from "@/components/crm/settings/PaymentsTab";
import { ServicesTab } from "@/components/crm/settings/ServicesTab";
import { DeliverablesTab } from "@/components/crm/settings/DeliverablesTab";
import { ServiceTermsTab } from "@/components/crm/settings/ServiceTermsTab";
import { TeamsTab } from "@/components/crm/settings/TeamsTab";
import { SocialTeamSetup } from "@/components/crm/social/TeamSetup";
import { UsersTab } from "@/components/crm/settings/UsersTab";
import { VendorsTab } from "@/components/crm/settings/VendorsTab";
import { HostingerVendorAdmin } from "@/components/crm/HostingerVendors";
import { HEAD_ROLES } from "@/lib/crm/types";
import { isHostingerBackend } from "@/lib/crm/backend";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Settings — Interior Home Expert CRM" },
      {
        name: "description",
        content: "Super admin controls: create employee logins, teams and reporting lines.",
      },
      { property: "og:title", content: "Settings — Interior Home Expert CRM" },
      {
        property: "og:description",
        content: "Super admin controls: create employee logins, teams and reporting lines.",
      },
    ],
  }),
  component: SettingsPage,
});

const TABS = [
  { id: "vendors", label: "Vendors" },
  { id: "users", label: "Users & logins" },
  { id: "teams", label: "Teams" },
  { id: "services", label: "Services" },
  { id: "payments", label: "Payment QR" },
  { id: "company", label: "Company details" },
  { id: "terms", label: "Service terms" },
  { id: "deliverables", label: "Deliverables" },
] as const;
type Tab = (typeof TABS)[number]["id"];

function SettingsPage() {
  const me = useCurrentUser();
  const [tab, setTab] = useState<Tab>("users");
  const roles = me.data?.roles ?? [];
  const isAdmin = me.data?.isSuperAdmin ?? false;
  const isHr = me.data?.isHr ?? false;
  const isHrHead = roles.includes('hr_head');
  const myDept = me.data?.profile?.department_id ?? null;
  // Employee logins are created by HR only; other heads get a read-only team list.
  const headScope =
    !isAdmin && !isHr && myDept && roles.some((r) => HEAD_ROLES.includes(r))
      ? myDept
      : null;

  if (me.isLoading) {
    return (
      <AppShell>
        <p className="loading-state text-muted-foreground text-sm">Loading…</p>
      </AppShell>
    );
  }

  if (!isAdmin && !isHr && !headScope) {
    return (
      <AppShell>
        <PageHeader
          eyebrow="Workspace"
          title="Settings"
          subtitle="Only the super admin or a team head can open settings."
        />
      </AppShell>
    );
  }

  const tabs = isAdmin ? TABS : TABS.filter((t) => t.id === 'users' || (isHostingerBackend && isHrHead && t.id === 'teams'));
  const canCreate = isAdmin || (isHostingerBackend ? isHrHead : isHr);

  return (
    <AppShell>
      <PageHeader
        eyebrow="Workspace"
        title="Settings"
        subtitle={
          isAdmin
            ? "Create logins, assign roles and organise teams. Employees cannot sign up themselves."
            : isHr
              ? "HR desk — create employee logins, set teams and designations, and run payroll."
              : "Your team members. Only HR can create or change employee logins."
        }
      />

      <div className="mt-8 flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={tab === t.id ? "pill pill-active" : "pill"}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="mt-6">
        {tab === "vendors" && isAdmin && (isHostingerBackend ? <HostingerVendorAdmin /> : <VendorsTab />)}
        {/* HR creates the Social Media team here, where it adds teams and employees; the server allows HR Head and Super Admin. */}
        {isHostingerBackend && (isAdmin || isHrHead) && tab === "teams" && <div className="mb-6"><SocialTeamSetup enabled /></div>}
        {tab === "users" && <UsersTab scope={headScope} canCreate={canCreate} />}
        {tab === "teams" && <TeamsTab />}
        {tab === "services" && <ServicesTab />}
        {tab === "payments" && <PaymentsTab />}
        {tab === "company" && <CompanyTab />}
        {tab === "terms" && <ServiceTermsTab />}
        {tab === "deliverables" && <DeliverablesTab />}
      </div>
    </AppShell>
  );
}
