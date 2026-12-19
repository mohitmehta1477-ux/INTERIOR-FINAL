import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { AppShell, useCurrentUser } from "@/components/crm/AppShell";
import { AttendanceTab } from "@/components/crm/hrms/AttendanceTab";
import { DesignationTab } from "@/components/crm/hrms/DesignationTab";
import { EmployeeCodeTab } from "@/components/crm/hrms/EmployeeCodeTab";
import { DocumentsTab } from "@/components/crm/hrms/DocumentsTab";
import { HolidayTab } from "@/components/crm/hrms/HolidayTab";
import { HierarchyTab } from "@/components/crm/hrms/HierarchyTab";
import { LeaveTab } from "@/components/crm/hrms/LeaveTab";
import { OfferTab } from "@/components/crm/hrms/OfferTab";
import { OverviewTab } from "@/components/crm/hrms/OverviewTab";
import { ReviewTab } from "@/components/crm/hrms/ReviewTab";
import { SalaryTab } from "@/components/crm/hrms/SalaryTab";
import { field } from "@/components/crm/hrms/shared";
import { AttendanceCorrections } from "@/components/crm/hrms/AttendanceCorrections";
import { HrDataManagement } from "@/components/crm/hrms/HrDataManagement";
import { HrPolicyCard } from "@/components/crm/hrms/HrPolicyCard";
import { LeaveBalances } from "@/components/crm/hrms/LeaveBalances";
import { PayrollTab } from "@/components/crm/hrms/PayrollTab";
import { Label } from "@/components/ui/label";
import { monthStart } from "@/lib/crm/hrms";
import { isHostingerBackend } from '@/lib/crm/backend';

export const Route = createFileRoute("/_authenticated/hrms")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "HRMS — Interior Home Expert CRM" },
      {
        name: "description",
        content:
          "Attendance and leave, employees and hierarchy, performance, payroll and documents.",
      },
      { property: "og:title", content: "HRMS — Interior Home Expert CRM" },
      {
        property: "og:description",
        content:
          "Attendance and leave, employees and hierarchy, performance, payroll and documents.",
      },
    ],
  }),
  component: HrmsPage,
});

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "attendance", label: "Attendance & Leaves" },
  { id: "people", label: "Employees & Hierarchy" },
  { id: "performance", label: "Performance" },
  { id: "payroll", label: "Payroll" },
  { id: "documents", label: "Documents" },
  { id: "data", label: "Data management" },
] as const;
type Tab = (typeof TABS)[number]["id"];

function HrmsPage() {
  const me = useCurrentUser();
  const [tab, setTab] = useState<Tab>("overview");
  const [month, setMonth] = useState(monthStart().slice(0, 7));
  const manage = me.data?.canManageTeam ?? false;
  // Payroll, salary records and hiring paperwork belong to HR only; the server refuses everyone else.
  const hr = me.data?.isHr ?? false;
  // Appointing a team head and changing who reports to whom stays with the HR Head and the Super Admin; the server checks the same.
  const editHierarchy = (me.data?.isSuperAdmin ?? false) || (me.data?.roles.includes("hr_head") ?? false);
  const period = `${month}-01`;
  const meId = me.data?.id ?? "";
  // A tab holding only confidential records is not offered to people who cannot open it.
  // Bulk removal is the Super Admin's alone; the server refuses everyone else.
  const superAdmin = isHostingerBackend && (me.data?.isSuperAdmin ?? false);
  const tabs = TABS.filter((t) => (t.id === "data" ? superAdmin : hr || (t.id !== "payroll" && t.id !== "documents")));
  const shown = tabs.some((t) => t.id === tab) ? tab : "overview";

  if (me.isLoading) {
    return (
      <AppShell>
        <p className="loading-state text-muted-foreground text-sm">Loading…</p>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <header className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <div className="min-w-0">
          <p className="eyebrow">People ops</p>
          <h1 className="mt-1.5 text-display">HRMS</h1>
          <p className="text-muted-foreground mt-3 text-sm">
            {hr ? "Attendance, leave, people, performance, payroll and documents." : "Attendance, leave, hierarchy and performance for your team."}
          </p>
        </div>
        <div>
          <Label className="text-xs">Period</Label>
          <input type="month" className={field} value={month} onChange={(e) => setMonth(e.target.value)} />
        </div>
      </header>

      <nav className="mt-6 flex flex-wrap gap-2" aria-label="HRMS sections">
        {tabs.map((t) => (
          <button key={t.id} type="button" onClick={() => setTab(t.id)} aria-pressed={shown === t.id} className={shown === t.id ? "pill pill-active" : "pill"}>
            {t.label}
          </button>
        ))}
      </nav>

      <div className="mt-6 space-y-6">
        {shown === "overview" ? <OverviewTab period={period} /> : null}
        {shown === "attendance" ? (
          <>
            <AttendanceTab manage={manage} period={period} />
            <AttendanceCorrections meId={meId} manage={manage} />
            <LeaveBalances />
            <LeaveTab manage={manage} meId={meId} />
            <HolidayTab manage={hr} />
            <HrPolicyCard />
          </>
        ) : null}
        {shown === "people" ? (
          <>
            <HierarchyTab canEditHeads={editHierarchy} canEditReporting={editHierarchy} />
            <DesignationTab admin={(me.data?.isSuperAdmin ?? false) || (isHostingerBackend && (me.data?.roles.includes("hr_head") ?? false))} />
            {hr ? <EmployeeCodeTab /> : null}
          </>
        ) : null}
        {shown === "performance" ? <ReviewTab manage={manage} period={period} /> : null}
        {shown === "payroll" && hr ? (
          <>
            <PayrollTab period={period} />
            <SalaryTab manage={hr} period={period} />
          </>
        ) : null}
        {shown === "data" && superAdmin ? <HrDataManagement period={period} /> : null}
        {shown === "documents" && hr ? (
          <>
            <DocumentsTab manage={hr} meId={meId} />
            <OfferTab manage={hr} />
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
