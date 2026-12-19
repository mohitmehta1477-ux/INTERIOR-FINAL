# Role-based CRM dashboard

## Goal
Rebuild the main dashboard as a clean command center inspired by the shared sample, while keeping the existing Interior Home Expert look. Every signed-in user will see only the numbers, work queues, charts, and recent activity relevant to their role and permitted records.

## Dashboard structure
- Add a compact welcome header with the user’s name, role, current date, and a clear “today” summary.
- Use four high-priority metric cards at the top, followed by role-specific analytics, daily work, recent activity, and detailed lists further down the page.
- Add useful empty, loading, and error states so the screen remains clear for new accounts with little data.
- Keep all sections responsive: four-column desktop overview, two-column tablet layout, and a simple stacked mobile view.

## Role-specific content
- **Super admin:** company pipeline, confirmed revenue, active projects, employee count, lead/collection trends, department workload, recent business activity, and pending actions across teams.
- **Sales head:** team leads, conversion and quotation value, executive distribution, overdue follow-ups, approvals, and team activity.
- **Sales executive:** own leads, today/overdue follow-ups, quotations, conversion progress, personal pipeline chart, and latest assigned work.
- **Finance head:** pending assignment, verification queue, monthly collections, project outstanding, payment trend, and recent payment requests.
- **Finance manager/executive:** only assigned verification work, personal collections, pending items, and recent finance activity.
- **Team head:** team projects, status mix, on-hold work, upcoming deadlines, escalations, and recent project activity.
- **Team member:** own active projects, deadlines, updates, assigned escalations, and personal work summary.
- **HR head/executive:** employee count, attendance, pending leave, payroll status, hiring, department overview, and current HR action lists.
- **Customer:** continue using the dedicated customer portal rather than exposing the internal staff dashboard.

## Visual direction
- Follow the sample’s information hierarchy: compact statistic cards, a dominant analytics area, side activity panel, and lower operational sections.
- Use the project’s existing semantic colors and warm professional identity rather than copying the sample’s purple/navy palette.
- Add distinct chart colors, restrained status accents, crisp tables, and subtle entrance/hover motion with reduced-motion support.
- Avoid nested cards and keep dense data easy to scan.

## Data and security
- Reuse the current role-scoped lead, quotation, project, payment, employee, attendance, leave, salary, offer, and escalation data.
- Keep database access rules authoritative; UI filtering will only refine already-permitted records.
- Do not add new tables or broaden any role’s access.
- Build recent activity from records the signed-in role can already access; no cross-team information will be exposed.

## Technical details
- Refactor the current dashboard into small role-aware sections and reusable metric/activity components.
- Extend the existing chart module for role-appropriate trend and distribution views.
- Reuse current query keys and data adapters, adding only missing reads that already exist in the adapter contract.
- Preserve the existing authenticated routing and sidebar behavior.

## Verification
- Check super admin, sales, finance, project-team, and HR dashboard states separately.
- Confirm each role sees its own/team scope and cannot see unrelated sections or records.
- Verify desktop and mobile layouts, long names/amounts, empty data, and chart rendering.
