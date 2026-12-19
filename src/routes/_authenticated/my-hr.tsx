import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { AppShell, useCurrentUser } from "@/components/crm/AppShell";
import { AttendanceTab } from "@/components/crm/hrms/AttendanceTab";
import { DocumentsTab } from "@/components/crm/hrms/DocumentsTab";
import { HolidayTab } from "@/components/crm/hrms/HolidayTab";
import { WorkLogTab } from "@/components/crm/hrms/WorkLogTab";
import { LeaveTab } from "@/components/crm/hrms/LeaveTab";
import { SalaryTab } from "@/components/crm/hrms/SalaryTab";
import { MyOffersTab } from "@/components/crm/hrms/MyOffersTab";
import { field } from "@/components/crm/hrms/shared";
import { AttendanceCorrections } from "@/components/crm/hrms/AttendanceCorrections";
import { LeaveBalances } from "@/components/crm/hrms/LeaveBalances";
import { Label } from "@/components/ui/label";
import { monthStart } from "@/lib/crm/hrms";

export const Route = createFileRoute("/_authenticated/my-hr")({
  head: () => ({
    meta: [
      { title: "My HR — Interior Home Expert CRM" },
      {
        name: "description",
        content: "Your own attendance, leave requests and salary slips in one place.",
      },
      { property: "og:title", content: "My HR — Interior Home Expert CRM" },
      {
        property: "og:description",
        content: "Your own attendance, leave requests and salary slips in one place.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MyHrPage,
});

const TABS = [
  { id: "attendance", label: "Attendance & Leaves" },
  { id: "salary", label: "Salary slips" },
  { id: "documents", label: "Documents" },
  { id: "worklog", label: "Daily work log" },
] as const;
type Tab = (typeof TABS)[number]["id"];

/** Personal HR corner for every employee — read-only apart from applying leave. */
function MyHrPage() {
  const me = useCurrentUser();
  const [tab, setTab] = useState<Tab>("attendance");
  const [month, setMonth] = useState(monthStart().slice(0, 7));
  const period = `${month}-01`;
  const meId = me.data?.id ?? "";

  if (me.isLoading) {
    return (
      <AppShell>
        <p className="loading-state text-muted-foreground text-sm">Loading…</p>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">My corner</p>
          <h1 className="mt-1.5 text-display">My HR</h1>
          <p className="text-muted-foreground mt-3 text-sm">
            Your attendance, your leave requests and your salary slips.
          </p>
        </div>
        <div>
          <Label className="text-xs">Period</Label>
          <input
            type="month"
            className={field}
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          />
        </div>
      </header>

      <nav className="mt-6 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={tab === t.id ? "pill pill-active" : "pill"}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <div className="mt-6 space-y-6">
        {tab === "attendance" ? (
          <>
            <AttendanceTab manage={false} period={period} meId={meId} />
            <AttendanceCorrections meId={meId} manage={false} />
            <LeaveBalances />
            <LeaveTab manage={false} meId={meId} />
            <HolidayTab manage={false} />
          </>
        ) : null}
        {tab === "salary" ? <SalaryTab manage={false} period={period} /> : null}
        {tab === "documents" ? (
          <>
            <DocumentsTab manage={false} meId={meId} />
            <MyOffersTab />
          </>
        ) : null}
        {tab === "worklog" ? <WorkLogTab meId={meId} /> : null}
      </div>
    </AppShell>
  );
}
