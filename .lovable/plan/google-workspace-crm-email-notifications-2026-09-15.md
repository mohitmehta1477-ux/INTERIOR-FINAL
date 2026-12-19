# Google Workspace CRM Email Notifications

## Goal
Send automatic CRM emails from `sales@interiorhomeexpert.com` for HR, sales, project, and payment activity, with recipients selected by role and context.

## What will be built
- Use the connected Google Workspace mailbox as the primary sender for all existing CRM emails.
- Keep business actions successful even if email delivery temporarily fails, while recording clear server errors for diagnosis.
- Send each recipient a separate email so employee, client, and management addresses are not exposed to each other.
- Extend role-aware recipients:
  - HR events: concerned employee/candidate, HR users, and super admin as appropriate.
  - Sales events: assigned executive, reporting/department head, and super admin; clients only for client-facing updates.
  - Project events: assigned team members/heads and super admin; clients only for customer-visible updates and according to their email preference.
  - Payment events: assigned finance user/head and super admin; clients for payment links, decisions, receipts, and payment status updates.
- Cover the important create, assignment, status-change, approval, escalation, payroll, offer, attendance, leave, quotation, project, and payment actions already available in the CRM.
- Preserve privacy: salary and employee-sensitive details will only go to the concerned employee, authorized HR users, and super admin—not unrelated department heads or clients.

## Technical details
- Route Gmail sends through the linked server-side Google connection; no mailbox password will be stored.
- Reuse the existing branded email shell and notification helpers rather than adding a separate queue or email database.
- Add centralized recipient lookup helpers for HR, department heads, finance heads, project members, and super admins.
- Add stable event keys where possible to prevent duplicate sends.
- Validate with a non-destructive mailbox profile check, targeted tests/type checks, and live preview checks of affected actions where feasible.

## Result
The CRM will send relevant emails automatically from the connected Google Workspace account, with role-based visibility and client-safe communication.
