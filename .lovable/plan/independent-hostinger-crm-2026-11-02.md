# Independent Hostinger CRM

## Required outcome
The Hostinger deployment runs the complete CRM without Lovable Cloud: login, employee accounts, password changes, records, quotations, payments, customer/vendor portals, private files, emails and reminders. Preserve existing records, ownership and role restrictions.

The current Hostinger website is not independent. Imported SQL and the prepared MySQL modules do not replace the active Cloud calls.

## Implementation
1. **Independent login and employee administration:** connect the existing MySQL identity/session foundation to sign-in, sign-out, password setup/reset, employee creation and role-verified administration. Preserve user IDs and separate protected roles; do not copy sessions or claim old passwords transfer.
2. **CRM data and permissions:** replace both shared data access and dedicated feature calls. Port project/team/customer visibility, private personal contacts and delivery-team payment restrictions to server-enforced checks.
3. **Business workflows:** integrate leads, quotation revisions and Head approvals, atomic Finance confirmation, execution child projects/stages, receipts, task/date locks, handover and final closure, vendor bidding/selection, and HR monthly attendance.
4. **Files, emails and reminders:** migrate private uploads to durable storage independent of Cloud; authorize downloads and uploads. Configure company email transport, password-reset delivery and scheduled reminders independently.
5. **Cutover package and verification:** reconcile the MySQL/MariaDB-compatible schema and imported data; document the actual required private Hostinger settings. Verify login, employee/password changes, each role’s access, quotations, payments, customer/vendor portals, files and emails on Hostinger before declaring migration complete.

## Technical approach
- Keep Node-only MySQL code outside the active Cloud SSR import graph; select the independent implementation for the Hostinger target without placing private keys in browser code.
- Parameterized queries, verified sessions, same-origin mutation checks, validation, rate limits, locked transactions and explicit response allowlists protect the migrated operations.
- Preserve the UUID relationships and exact decimal amounts in existing migration tools. Validate MariaDB compatibility against the actual Hostinger engine, not assumed MySQL equivalence.
- Add focused permission and business-rule regression tests and a dependency audit: the Hostinger target must make no runtime calls to Cloud auth, database, storage or managed email services.
- The existing Cloud deployment remains separate during implementation; it is not a runtime fallback for Hostinger.

## Verification prerequisites
Real Hostinger MySQL access, private email settings, durable file storage and deployment access are not available in this workspace. Code and local tests can proceed; hosted integration tests and final cutover remain blocked until those are supplied securely/configured on Hostinger. Do not ask the user to paste passwords or private keys into chat.

## Acceptance
- Hostinger login and employee/password administration work without Cloud credentials.
- All CRM feature paths use the independent implementation, not just the common adapter.
- Unauthorized users cannot read personal contacts, customer rates or restricted payments.
- Finance retries cannot create duplicate execution projects or partially initialized stages.
- Uploaded documents survive redeploys and are downloadable only by authorized users.
- The required hosted workflows pass with real accounts and read back through the UI; unverified areas are reported explicitly.