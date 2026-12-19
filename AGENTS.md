<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Linting

The `lint` script runs Oxlint with the rules in `oxlint.config.ts`.
Run it after changing code and fix each finding in the code: do not disable a
rule, add an ignore or add a cast. Fix type errors first.

Common findings:

- Unhandled promise: `await` it, return it or give it a `.catch()`. Use `void`
  only when a failure needs no handling.
- `as` cast: check the value instead.
- `sort()` or `reverse()`: use `toSorted()` or `toReversed()`.
- Impure render: read the clock, random values and refs in an effect or a
  handler.
- Component defined inside a component: move it to module level.
- File over 600 lines: move a component, hook or helper into its own file.

## Project rules (imported with the code)

- Store employee professional contacts in `profiles.phone` and personal contacts in a separate RLS-protected table so existing team/customer contact paths never expose personal numbers.
- Reuse the employee contact schema in onboarding UI and server validation so both required numbers follow identical validation rules.
- Finance finalization must return the execution child project ID so payment requests and events link to that child, not the design parent.
- Customer portal quotations are scoped by project_id and the project's originating quotation_id; paid quotes from sibling projects must not leak into the selected project.
- The customer execution project's Handover tab reads its parent design project's handover through the existing RLS-protected read; all customer projects remain explicitly selectable.
- Finalize execution payments and their stages with the locked database operation and unique originating quotation index; this prevents duplicate children and partial payment initialization.
- Read project lists through the role-aware database projection and delivery payment status through the status-only RPC; raw financial columns and payment rows must remain inaccessible to delivery roles.
- Queue execution projects without a configured Construction Head and assign waiting projects when that department's Head is set; never invent employee accounts to fill configuration gaps.
- Store final execution sign-off separately from the parent design handover and enforce closure prerequisites in the database; customer acceptance, completed tasks, resolved issues and cleared dues cannot be bypassed by status changes.
- Customer team contacts include the selected project's team and its same-customer, same-lead parent design team and handover author; this retains delivery attribution after execution begins without leaking sibling projects or personal contacts.
- Vendor onboarding uses a Super Admin-authorized server function and a separate vendor role; pincode opportunities and bids use database RPCs so customer quotation rates never reach vendor screens.
- Validate vendor opportunity responses with a stripping allowlist before returning them to the browser, so extra customer pricing fields cannot leak through future RPC changes.
- Execution assignment targets and date controls use the same database permission helpers as mutation guards; only Construction Head assigns Site Engineers and only the assigned engineer enters dates.
- Keep the Hostinger migration separate from the active Cloud deployment until database, auth, authorization, storage and transactional flows are verified; changing the shared CRM adapter alone leaves dedicated feature paths on Cloud.
- The build-time `CRM_BACKEND=hostinger` switch selects the MySQL adapter, whose unmigrated methods throw a clear pending message instead of falling back to Cloud; `/api/hostinger/account` returns 404 unless that switch is set and loads `deploy/hostinger` modules at request time so they never enter the Cloud bundle.

- This project is the Hostinger deployment source (GitHub → `npm run build:hostinger`, `npm start`) with no Cloud connection or Cloud `.env`; the separate Cloud CRM project remains the Cloud runtime.

- Hostinger/MySQL implementation rules live in `deploy/hostinger/AGENTS.md`; read them before touching Hostinger code anywhere.
- Keep Hostinger Dashboard selection separate from sign-in landing; the shared summary must read payments and escalations through Hostinger operations, not Cloud server calls.
- Hostinger SMTP delivery uses a Node-only serialized dispatcher on startup, successful requests and a one-minute timer; existing transactional jobs and row locks preserve retries across restarts without requiring an external email scheduler.
- Offer previews and printed letters use the same document renderer; format stored plain text into clauses and a compensation table without changing employment terms, so editable content and printed output stay consistent.
- Offer PDF downloads and SMTP attachments use the same browser-safe PDF renderer with a bundled logo; email jobs snapshot saved terms and derive recipient/idempotency from the locked offer, preventing arbitrary sends and duplicate clicks.
- Hostinger payslip details use a separate additive table keyed by salary slip ID; shared validation and cent-based totals drive both client and server, while locked profile snapshots preserve employee identity and existing salary summaries.
- Resolve sales positions separately from access roles; managers retain reporting-chain sales access, while one transactional hierarchy helper validates manual changes and refreshes assignments after position changes without inventing accounts or choosing among multiple managers.

- HRMS employee-ID editing reuses the profile update operation and server-verified HR permissions; it must not create a second employee identity.
- Install self-contained module-load recovery before client scripts with a session-scoped retry guard; failed route chunks must not cause reload loops or change backend selection.
- Biometric source networks are Super Admin-editable settings rather than hardcoded values; attendance and device-specific authentication stay disabled until real protocol communication and its security are verified.
- Interior quotation authoring uses the browser-safe fee allocator for checked deliverable rows instead of adding a second area charge; persisted rows retain service attribution and manual revision selection.
- Quotation forms derive default payment schedules synchronously; interior custom amounts and saved schedules override defaults only for matching part counts, with cent-based total validation before submission, so manual allocations survive revisions without stale service schedules.

## Code-check conventions
- Untrusted values (JSON columns, API replies, form selects) are read through `src/lib/checked.ts`, `src/lib/json-shapes.ts` and `src/lib/crm/row-shapes.ts`, never cast. Why: the lint rules reject `as` casts and `any`.
- Server code types its database client as `DbClient` from `src/lib/db-client.ts`. Why: the generated table types then check every insert and select.
- A file that nears 600 lines is split by feature: server functions into a sibling `*.functions.ts`, big components into a folder of sections fed by one hook (see `src/components/crm/quotation-dialog/`). Why: `max-lines` fails the build.
- `deploy/hostinger/mysql/hr.mjs` re-exports `hr-extras.mjs`; shared HR helpers live in `hr-shared.mjs`. Why: callers import everything from `hr.mjs`.
- Social Media permissions come only from HRMS records by ID (linked department, department head, designation reporting lines, each person's reporting head); never add a name or job-title match. Why: the user's hierarchy must follow HR changes without code edits. Details in `deploy/hostinger/mysql/AGENTS.md`.
- Project deletion lives in `deploy/hostinger/mysql/project-delete.mjs`: Super Admin only, one transaction, child rows without a cascade are removed explicitly, payment records (requests, links, proofs, events, refunds) included. Why: the user chose that deleting a project removes everything; a new table keyed by project must be added to that list. Single Finance desk payments are removed by `payment-delete.mjs` (Super Admin only), which reopens a confirmed instalment's stage and refuses a confirmed advance while its project exists.
- Ad campaigns (Meta Ads, Google Ads) live in `deploy/hostinger/mysql/ads*.mjs` and hang off a Marketing task of work type `ad_campaign`; they reuse the social task's HRMS scope, review stages and saved Google/Meta apps, and only `ads-rules.mjs` decides who may edit or run a campaign. Why: the user wants ads counted as ordinary Marketing work with no new roles, and launch only after the existing approval.
- A platform refusal of an ad action is returned as `{ ok: false, reason, detail }` (detail passed through `safeDetail`), never thrown. Why: the Manager must see the platform's own reason, while the shared error path hides provider text.
- Scheduling a social post always queues a real post in `social-publishing.mjs` (jobs in MySQL, sent by the one-minute timer); `social-change` has no reminder-only `schedule`, and its `publish` is only the fallback for content posted outside the CRM. Why: the user requires API publishing, never reminders.
- Every publishing attempt writes one row to `hostinger_social_publish_log` with the platform's message passed through `safeDetail`; only people who manage the task read it, and notifications never carry provider text. Why: Managers need the platform's own reason, others must not see it.
- The publishing form on approved work is always rendered for the task's managers with every platform and its connection state from `social-publishing` (`accounts`); a platform that is off, unconnected or already posted is only excluded from the send, and each platform carries its own text, hashtags and time. Why: the user must never see the form disappear, and platforms publish independently.
- A designation in the linked Social Media department with no role or the form's default sales role gives `team_member` in `accounts.mjs` `position()`, matched by department ID. Why: new positions HR adds must be assignable without code changes.
- `socialPermissions`: review checks use `manager` (never own work), publishing checks use `publisher` (also a Manager's own task). Why: Managers publish their own Head-approved work.
- Social work is done from its final approval: `workDone`, `isOverdue`, `approvedOnTime` and `approvedUnits` in `social-rules.mjs` (mirrored in `social/shared.ts`) are the only place that decides completed, overdue, on time and target units; no screen or query tests `status === 'completed'` for that. Why: dashboards, reports, reminders and targets must never disagree.
- The Social Media menu is six entries in `social/sections.ts`; a new screen becomes a view (`sub`) of one of them with its lowest level, and old `tab` values stay in `LEGACY`. Why: the user asked for six direct menus without losing any function.
- Rules for bulk removal (Social and HRMS), payroll, ad budgets, ad accounts, outside campaigns and where new handler actions go are in `deploy/hostinger/mysql/AGENTS.md`; read it before changing those files. Why: they apply to that folder only.
- Salary slips, salary structures, pay set-up and payroll are read only by HR and the Super Admin; anyone else gets only their own slip after HR shares it, and only the HR Head or Super Admin finalises a slip or changes a finalised one. Why: salary is confidential and finalisation is the review step.
