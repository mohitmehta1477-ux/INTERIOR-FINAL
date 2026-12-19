# Hostinger Node.js + MySQL migration

## Result
Run the existing CRM's frontend and backend on Hostinger Node.js Web App, using MySQL and deploying code through GitHub. Preserve the current screens, role access, quotation/payment flow, customer portal, HR and vendor workflows.

## Safe rollout
1. Keep the current live CRM on Lovable Cloud while preparing a separate Hostinger target. Do not switch the domain or active database during development.
2. Add a Node.js deployment configuration and deployment instructions for Hostinger. Verify the account can run the generated full-stack app and reach the chosen MySQL database before treating hosting as ready.
3. Convert data access, login/session handling and private file access to the new backend, feature by feature. Reuse existing validation and UI rather than redesigning the CRM.
4. Import existing records with their ownership and project links intact. Import available user identities and require secure password setup where existing passwords cannot be transferred. Move uploaded file bytes as well as their references.
5. Configure company email, reminders and scheduled jobs for the new hosting environment.
6. Test real role-wise workflows on the Hostinger test site, reconcile imported records and payment balances, then perform a final data sync and domain cutover with a rollback path.

## Rules to preserve
- Personal employee numbers stay private; team/customer screens share professional numbers only.
- Design/delivery roles cannot access payment amounts or financial timelines; they retain stage status and payment requests.
- Finance confirmation creates one execution child project and its remaining quotation stages atomically, including retries.
- GST-off and discount quotations remain held until the correct Head approves.
- Only Construction Head assigns execution Site Engineers; only the assigned Site Engineer enters execution dates, which then lock.
- Vendor views are pincode-scoped and exclude customer rates; vendor selection hides opportunities from other vendors.
- Final execution closure requires completed tasks, resolved issues, cleared dues and customer sign-off.
- Customer project, quotation, team and file access cannot leak sibling or other-customer records.

## Technical approach
- Keep TanStack Start/React; use a separate Node deployment target rather than replacing the router or breaking Lovable preview.
- Inventory includes 46 public application tables and 48 source files referencing Cloud database/auth clients outside generated integrations. The shared CRM adapter does **not** cover all features.
- Implement MySQL-backed server services with parameterized queries and server-verified sessions. Recreate PostgreSQL RLS protections as explicit server authorization and safe response projections; no browser database credentials.
- Port PostgreSQL-specific functions, triggers, JSON operations and date handling deliberately. Use InnoDB transactions, row locks and unique keys for payment confirmation, child creation, receipt numbering and vendor award.
- Replace all dedicated Cloud auth/storage/server-function paths, not just the shared adapter. Preserve same-origin public quotation/payment/receipt links and secure scheduled endpoints.
- Keep private documents in durable storage with authorized downloads; never depend on unverified deployment-folder persistence.
- Add regression tests for business rules and negative cross-role access checks; verify hosting build/start behavior on the actual target.

## Needed for final migration
- GitHub connection through Lovable's Project settings → Git, then repository selection in Hostinger.
- Hostinger deployment settings and a reachable MySQL database; enter credentials only through secure secret settings, never chat.
- Existing data export from Lovable Cloud → Advanced settings → Export data, plus uploaded files and available user identity exports. Missing exports block data migration, not code preparation.
- Working company email configuration on the new host. Managed connection credentials must not be assumed portable.

## Completion criteria
Do not call the migration complete until Hostinger login, lead submission, approvals, Finance confirmation, customer portal, vendor access, private uploads and reminders are verified. Missing hosting access, exports or provider configuration remain explicit blockers; the live CRM stays unchanged until cutover.