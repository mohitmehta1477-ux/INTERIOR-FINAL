# Roadmap

## Audit and simplification of Social Media, Marketing, Ads and HRMS (user, 19 Dec — import of video-approval-workflow-main.zip)
- [x] Code imported as it was; database, logins and files stay on Hostinger MySQL. No Cloud added, nothing deployed.
- [x] Social Media menu: 23 entries became six (Dashboard, Tasks, Content & Publishing, Ad Campaigns, Reports, Settings); every old screen is a tab inside one of them and old links still open the right screen.
- [x] Tasks: all tasks, board, approvals (Manager review, optional Head review, deadline requests), revisions and monthly plan & targets in one workspace.
- [x] One counting rule: work is done from its final approval; overdue = unapproved and past deadline; on time = approved by the deadline; employee targets count approved delivered units; platform targets count confirmed posts once.
- [x] Reports in four tabs (Social Media Analytics, Marketing & Ads, Employee Performance, Publishing); detail folded away; month-at-a-glance cards and target bars on the Dashboard.
- [x] Ads: budget, spend, impressions, clicks, CTR, leads, CPL, conversions, attributed revenue and ROAS in the report; raising a launched campaign's budget needs approval by a reviewer who did not ask.
- [x] Super Admin data management: single and bulk delete of tasks / monthly plans, publishing records and media with typed confirmation, dependency checks and audit log.
- [x] HRMS in six sections; leave balances, attendance correction requests, shift timings and late marks, approved leave written into attendance, reusable salary structures, payroll from approved attendance with HR Head finalisation; salary visible only to HR, Super Admin and the employee's own shared slip.
- [x] Checks: code check 0 findings, 113 app tests, 406 Hostinger tests on a private MariaDB, all-additive-tables.sql imported twice, and the screens used in the built app on a sample database as Super Admin, employee (phone width) and HR Head.
- [x] Several authorised Meta and Google Ads accounts per platform; campaigns created outside the CRM read in with figures and leads, without duplicates.
- [x] Super Admin bulk removal of HRMS records with typed confirmation, dependency checks and audit log.
- [ ] Waits on the user: import all-additive-tables.sql on Hostinger, redeploy from GitHub, and test with real Meta and Google ad accounts (Google lead-form answers and outside-campaign reads were tested only against imitated platform replies).
- [ ] Hosted: import all-additive-tables.sql (four new tables), redeploy, then real-account checks for publishing, ads and budget changes. Waits on the user.


## Publishing form always shown (user, 19 Dec)
- [x] Form always shown to the Manager on approved work, with Publish now and Schedule publishing, also when automatic publishing is off or an account is not connected.
- [x] YouTube, Facebook and Instagram always listed with their own connection status; only a platform that cannot be sent to is held back, the others go out on their own.
- [x] Each platform has its own title (YouTube), caption / description, hashtags, settings and its own date and time.
- [x] Published link and post ID were already saved automatically by the server; unchanged (covered by the existing database tests).
- [x] Approved content holds only finally approved work; work forwarded to the Head cannot be queued or recorded until the Head approves (new database test).
- [x] Checks: code check 0 findings, 110 app tests, 378 Hostinger tests on a private MariaDB, and the form used in the running app on a sample database as Manager (publishing off, then on with only Facebook connected; Facebook scheduled alone).
- [ ] `deploy/hostinger/AGENTS.md` is not in the uploaded code; the rules in the root AGENTS.md were followed. No new table. Real posts not sent. Hosted check waits on the user's redeploy.

## Social Media Executive (user, 19 Dec)
- [x] "Social Media Executive" added to the Social Media team's positions (reports to Social Media Manager); gets Marketing and Social Media work like the other members. Created by pressing "Set up Social Media team" again; nothing existing is changed.
- [x] Assign work explains why a person is missing from the list.
- [x] A new position HR adds to the Social Media team without a team role (the form's default is the sales role) now makes its people team members on Add employee and on changing an employee's position, so they show in Assign work, Plan the month, repeating briefs and targets. Database test passes. People already saved with such a position need their position saved once more in HRMS.
- [ ] Hosted: redeploy, press "Set up Social Media team", then HR gives the executive that position and reporting head in HRMS. Team database test passes on a private MariaDB. Waits on the user.

## Publish step after approval (user, 19 Dec — import of ad-campaign-control-main.zip)
- [x] Code imported into this project as it was; database, logins and files stay on Hostinger MySQL. No Cloud added.
- [x] Approved work reads "Approved · ready to publish"; Managers get a Publish button on each approved card (Approved content, Publishing) and in the task window, which opens the publishing form.
- [x] Publishing form shows Publish now / Schedule publishing before a platform is ticked; when publishing is switched off or no account is connected, a clear box says so, with "Open API settings" for the Super Admin.
- [x] Checks: code check 0 findings, type check clean, 106 app tests (3 new). Not opened in the running app (no database in this preview) and Hostinger database tests not run here.
- [x] "Shows in Approved without approving": user could not say where; no such path found, and a test now holds that only finally approved work is listed there.

## Real automatic publishing, no reminders (user, 19 Dec)
- [x] Normal publishing form on an approved task is the CRM's own posting through the connected YouTube, Facebook and Instagram accounts: Publish now or Schedule publishing, several platforms at once, each with its own format, title (YouTube), caption and tags.
- [x] Reminder-only scheduling removed from the screen and refused by the server. Manual link entry kept only as a closed, optional fallback for content published outside the CRM, and refused while a post for that platform is queued.
- [x] Scheduler: due posts are kept in Hostinger MySQL and sent by the server's own one-minute timer, started at launch, so a restart resumes them and nobody has to be signed in.
- [x] Per-platform status, saved post ID and link, automatic retries (three attempts for a busy or unreachable platform), manual Retry, and a publishing log with the platform's own reason (Manager, Head, Super Admin only).
- [x] Manager approval unchanged: publishing opens only after approval.
- [x] Checks: code check 0 findings, type check clean, 103 app tests, 375 Hostinger tests on a private MariaDB with simulated platform replies, all-additive-tables.sql imported twice, and scheduling, Publish now, the refusal, Retry and the log used in the running app on a sample database (a made-up Facebook token, refused by Facebook as it should be).
- [ ] Hosted: import all-additive-tables.sql again before deploying (two new tables today: hostinger_social_publication_text, hostinger_social_publish_log). Waits on the user.
- [ ] Real posts: none sent. Needs the three accounts connected in Social Media settings and automatic publishing switched on by the Super Admin on the live CRM.

## Upload step and delete buttons (user, 19 Dec)
- [x] Upload step on an approved task: tick several platforms at once; Title, Caption and Keywords fields saved with each platform's entry, for a schedule reminder and for recorded links (one link per platform).
- [x] Manager's Delete button on a wrong post entry (removes the CRM entry and its queued post; the post on the platform itself is not touched) and on a wrong uploaded file (refused while a waiting post or the ad campaign uses it). Employees see no delete button; the server refuses them.
- [x] Checks: code check 0 findings, type check clean, 103 app tests, 374 Hostinger tests on a private MariaDB, all-additive-tables.sql imported twice, and the whole path used in the running app on a sample database as Manager and as employee.
- [ ] Hosted: import all-additive-tables.sql again before deploying (one more table: hostinger_social_publication_text). Waits on the user.

## Meta Ads and Google Ads (user, 19 Dec — import of social-media-insights-dashboard-main.zip)
- [x] Code imported into this project as it was; database, logins and files stay on Hostinger MySQL. No Cloud added.
- [x] Ad tasks: work type "Ad Campaign", always Marketing work, assigned by a Manager to their reporting employees; monthly targets, approvals and performance count them as any task. No new role, designation or team.
- [x] Campaigns: the assigned employee prepares a Meta (leads or traffic) or Google Search campaign on the task and submits it instead of a work file; the reviewer launches, pauses and resumes it only after approval. A refused launch shows the platform's own reason and continues where it stopped.
- [x] Connection: Super Admin connects the Meta ad account and the Google Ads account in API settings with the saved Google and Meta apps and the same return addresses; Google Ads developer token saved sealed.
- [x] Menu: "Ad campaigns" entry; ad figures (spend, impressions, clicks, Lead Desk leads, cost per lead) at the top of the Marketing report.
- [x] Lead Desk: Meta lead-form answers are brought in every ten minutes, and enquiries through an ad's CRM enquiry link are marked, both with "Meta Ads · campaign" / "Google Ads · campaign" as the source.
- [x] Checks: code check 0 findings, type check clean, 103 app tests, 372 Hostinger tests on a private MariaDB (16 new for ads, with simulated Meta and Google replies), all-additive-tables.sql imported twice without error.
- [ ] Hosted: import all-additive-tables.sql again before deploying (five new tables: hostinger_ads_settings, hostinger_ads_accounts, hostinger_ads_campaigns, hostinger_ads_metrics, hostinger_ads_leads). Waits on the user.
- [ ] Real platform checks: none run. Needs the user's Meta app with permission to manage ads (ads_management, ads_read, pages_manage_ads, leads_retrieval) and an approved Google Ads developer token.
- [ ] Phone app (earlier request): the expo folder exists with no screens built. Not started in this round.

## Analytics dashboard screens (user, 19 Dec — import of screenshot-perfect-main.zip)
- [x] Code imported into this project; database, logins and files stay on Hostinger MySQL. No Cloud added.
- [x] Analytics dashboard at the top of Social media report (Head, Manager, Super Admin): Overview, YouTube, Facebook and Instagram tabs, KPI cards, date filter bar, charts, last-sync time per account, Refresh figures.
- [x] Content table with thumbnails, search, kind filter, sorting and pages; top and lowest performers; Shorts versus long-form split on the YouTube tab.
- [x] Excel and PDF export of the tab on screen and of both reports (made in the browser with fflate and pdf-lib; PDF prints Latin text only).
- [x] Publishing report at the top of Published content; Employee report under Employee performance (an employee sees only their own row).
- [x] Checks: code check 0 findings, type check clean, app tests and Hostinger tests on a private MariaDB, all-additive-tables.sql imported twice without error, and every part used in the running app on a test database with sample figures as Manager and as Video Editor.
- [ ] Hosted: import all-additive-tables.sql again before deploying (four new tables: hostinger_social_daily_metrics, hostinger_social_post_daily, hostinger_social_post_details, hostinger_social_sync_state); the copy in Files is up to date. Real platform figures are unchecked. Waits on the user.

## Design and preview (user, 17 Dec)
- [x] Videos play and images show in place in Review queue, Approved content and Media library, with download and full screen; checked in the running app on a test database (a non-team account is refused the file).
- [x] Super Admin sign-in opens the main CRM dashboard.
- [x] Premium light design through shared theme tokens: pastel KPI cards, fold-to-icons side menu with active highlight, buttons, badges, tables, progress, loading and empty states. Looked at: main dashboard, Social Media, HRMS, phone width. Other screens inherit the shared styles and were not opened one by one.
- [x] Split-screen login page with interior picture, burgundy and gold accents; sign-in unchanged.
- [x] People with only a Social Media role see just Social Media and My HR (user confirmed My HR stays); other pages send them back. Checked in the running app on a test database; this now also holds for someone who carries a sales role as well (user asked, 17 Dec); only the Super Admin sees everything.
- [x] Project delete for Super Admin only (user, 17 Dec): Delete button with confirmation on the project page, server refuses every other role, history entry written; the project's payment records are deleted with it (user chose "delete everything"), a design project with an execution project is refused until that one is deleted.
- [x] Menu and team screens show the HRMS designation (e.g. Social Media Head) instead of the access role name, for every employee and every role (user, 17 Dec); role name stays only when no designation is saved. 3 tests; checked in the running app on a test database as Head, Manager and Video Editor.
- [x] Finance desk: Delete payment for Super Admin only (user, 17 Dec), with confirmation and history entry; removes link, proof, receipt, refunds and events; a confirmed instalment's stage becomes pending again; a confirmed advance is refused while its project exists (delete the project instead). Project delete now removes receipts too.
- [ ] No deployment. No database change in this round.

## Gap 7 — notifications (user, 16 Dec)
- [x] Already in place and left as they are: assignment, submission, revision, approval, deadline requests and decisions, publishing success / failure / manual check, all through the CRM notifications.
- [x] Added: task due within 24 hours (employee), overdue task (employee and their HRMS reporting manager), platform sign-in running out or needing Reconnect (the Super Admin who connected it); each sent once. 3 new database checks; 343 Hostinger and 80 app tests pass on a private MariaDB. Not looked at in the running app (no screen changed).
- [ ] No deployment. Before deploying, import `all-additive-tables.sql` again (adds `hostinger_social_reminders`); the copy in Files is up to date.

## Gap 6 — work type and automatic targets (user, 16 Dec)
- [x] Work Type dropdown (Video Shoot, Video Editing, Graphic Design, Thumbnail, Reels, YouTube Video, Marketing Creative, Other) in Assign work, Plan the month and the monthly report filters; older tasks read as Other.
- [x] Monthly targets count by themselves: work on approval, publishing only after a confirmed post, a retry never twice; assigned, completed, published and remaining shown in the monthly report. Day / week / month unit targets count approved work too.
- [x] Checked: code check clean, 80 app tests and 340 Hostinger tests on a private MariaDB, and the screen in the running app on a test database (the approval and the confirmed post were set directly in the test database for the screen check; the real steps are covered by the database tests).
- [ ] No deployment. Before deploying, import `all-additive-tables.sql` again (adds `hostinger_social_task_types`); the copy in Files is up to date.

## Gap 5 — monthly plan and progress (user's brief, 16 Dec)
- [x] A Manager or Head assigns a whole month of tasks in one go (category, instructions, employee, deadline); tasks added later through Assign work count in the same month.
- [x] Monthly report: total assigned, completed, in progress, pending, under review, overdue, completion percentage, working hours, per-employee and task-wise progress; Employee, Month and Marketing / Social Media filters; approved work counts as completed.
- [x] Employee sees their own month, Manager their reporting employees, Head the department, Super Admin everything.
- [x] Checked after import into this project (16 Dec, social-account-connector-main.zip): code check clean, 80 app tests and 338 Hostinger tests pass on a private MariaDB, and the screen was used in the running app on a test database as Manager and as employee.
- [x] SQL file saved to Files again as hostinger-all-additive-tables.sql (no new table in Gap 5); setup guide updated (step 14).
- [ ] No production deploy without the user's approval. Before deploying, import `all-additive-tables.sql` (adds `hostinger_social_publish_formats` from Gap 4).

## Gap 4 — publishing workflow (user's brief, 16 Dec)
- [x] Content formats with matching fields: YouTube regular video / Short (title, description, tags, thumbnail, visibility; a Short is checked for length and shape before queueing); Facebook image, text, video, Reel, multi-image; Instagram image, Reel, carousel.
- [x] One or several platforms in one go, each its own post; Publish now or Schedule later; Marketing and Social Media tasks both publish, and a marketing task can still close as an internal delivery.
- [x] Per-platform status (Scheduled, Uploading, Processing, Published, Failed, Cancelled, Needs a manual check), Retry for a failed platform only, no second post for a published platform, platform post ID and link kept.
- [x] Large media from the browser to CRM storage re-checked: pieces, resume, progress, cancel, retry, limits, private storage and two-hour media links (existing checks pass, nothing was missing).
- [ ] Real platform checks: none run. Everything above was checked with simulated Google and Meta replies and in the running app on a test database. Needs the user's own Google and Meta apps and connected accounts.
- [ ] No production deploy without the user's approval. New table to import first: `hostinger_social_publish_formats` (in `all-additive-tables.sql`).

## Social Media team set-up
- [x] HR Head sets the team up from Settings → Users or Teams; a Super Admin is not needed (server already allowed it; button added on Teams).

## Social account connections
- [x] Connect with Google (YouTube) and Connect with Facebook / Instagram: app settings, sign-in, choosing the channel, Page or Instagram account, sealed storage, automatic renewal, Reconnect, Disconnect and Test with a status line. 8 checks pass on an isolated MySQL with simulated provider replies; the screen was exercised in the running app on a test database (16 Dec) with a stubbed Google sign-in page.
- [x] Large videos go to YouTube and Facebook in pieces (above 24 MB); 5 checks with simulated replies.
- [x] Shorts and Reels as a choice when queueing a post, and Facebook Reels (see Gap 4).
- [ ] Real check on Hostinger: import `all-additive-tables.sql`, redeploy, save the company's own Google and Meta app, connect each account and post one real file. Waits on the user's provider apps and hosting access.

## Follow-up controls
- [x] Add next-follow-up scheduling, outcome and notes in Follow-ups and the Head sales dashboard, using the same atomic Hostinger save. Form submission/readback and Head/executive visibility pass on isolated MariaDB; visible queues refresh every 30 seconds.
- [ ] Verify Follow-ups and Head dashboard on the hosted site after GitHub → Hostinger redeploy; local preview currently fails before sign-in, so hosted display remains unchecked.

## Customer project contacts
- [x] Exclude Sales Head and Designer/Design Head from customer contacts across design/execution projects; retain Executive, Manager and other linked staff. All 11 isolated MySQL portal tests pass, including role, department leadership and saved designation exclusions; hosted display awaits redeploy.
- [x] Show the assigned Executive, their Manager and Head and all project-linked team members with saved designations and professional numbers on customer projects. Owned design/execution reads, current designation lookup and unrelated-staff exclusion pass on isolated MariaDB.
- [ ] Verify My projects → My team on the hosted site after redeployment with customer access; actual hosted contacts and employee assignments are not accessible here.

## Hostinger database only
- [ ] Every CRM record must be saved in the Hostinger (MySQL) database only; no app data in browser storage or the Cloud backend. Checked now: only the chunk-reload counter and the Cloud preview auth helper touch browser storage, and neither stores CRM records.

## Customer project login email
- [x] Surface skipped customer invitations, email both new and existing customers after payment confirmation, shorten SMTP message IDs, and let Finance resend login instructions; 27 focused tests pass on real MariaDB, including payment-to-invite, resend, setup and sign-in.
- [ ] Hosted inbox receipt awaits GitHub → Hostinger redeploy and Finance → Send customer login on the already-confirmed request; actual SMTP/inbox delivery is not verified here.

## GST-off quotation approval
- [x] Let any active Sales Head or Super Admin approve/reject a pending internal quotation review (never the requester), notify every one of them, and show pending reviews to every Sales Head in the approvals inbox; reproduced the 403 on real MariaDB, new check passes, 223 Hostinger database checks and 16 unit checks pass. Hosted click-through still needs the GitHub → Hostinger redeploy.

## Interior quotation fee breakdown
- [x] Allow custom interior milestone amounts and labels for 2D/3D payments, retaining saved allocations and blocking mismatched totals; 10 focused checks pass, preview build OK. Browser remains blocked by existing preview configuration; actual hosted save/readback awaits redeploy/access.
- [x] Repair new Interior Designing Only payment-part controls and show persisted milestones in quotation details; reproduced missing control, restored selectable parts, synchronous amounts and revision labels. New-form and revision checks pass; hosted browser verification still needs redeployment/access.
- [x] Split the existing design fee equally across checked deliverables and display the fee above; eight allocator/form submission tests pass, including GST and unchanged total. No schema or attendance changes.
- [ ] Hosted draft save/readback verification needs Hostinger redeployment and signed-in access; local browser verification is blocked by preview backend selection and missing Cloud configuration, which were not changed.

## Biometric PHP bridge
- [x] Save the current completed bridge and Super Admin whitelist implementation as Git milestone `21047a8`, as requested.
- [ ] Deploy and verify the authenticated bio.interiorhomeexpert.com PHP bridge with the shared Hostinger secret, Super Admin-editable IP/CIDR whitelist (initial 182.69.182.68/32) and one real device punch; hosted PHP/cURL and live delivery are not accessible here.
- [ ] Keep production attendance and device-specific authentication disabled until the captured protocol and its security capabilities are verified; empty whitelist remains supported for future networks.

## HRMS hierarchy editing
- [x] HR Head and Super Admin change the appointed team head and employee reporting in HRMS → Hierarchy; every screen that shows them reloads. Checked in the running app on a test database (16 Dec); HR Executive is refused by the server.
- [ ] Clarify whether a team needs two appointed heads; current data and permissions support one appointed head, while multiple employees may hold a Head designation.

## Preview module loading
- [x] Failed route imports recover with one guarded reload; four regression tests and browser simulation pass. Account connection failures display a warning without unhandled errors; Hostinger settings are unchanged. Actual hosted sign-in remains unverified.

## Quotation revision repair
- [x] Save revision stays clickable, lists what is missing and moves to the first missing field. Checked by the dialog test only, not in the running app.
- [x] A revision reopens on its saved service, parts, labels and amounts (dialog test).

## Sales reporting correction
- [x] Address Arup screenshot: staff cards, sidebar and team views display the saved Sales Manager designation rather than the generic Executive access label.
- [x] Support Head → Manager → Executive assignments, editable existing designations, shared manual reporting guards and transactional legacy assignment repair; 26 focused checks pass, real MySQL checks skipped without a test database.
- [ ] Hosted reporting activation waits on redeploy and saving the Sales Manager/Executive designations; actual hosted employee assignments are not accessible here.

## Offer letter delivery
- [x] Add PDF download and candidate-email controls for saved HR offers, using one logo-bearing PDF renderer and existing persisted SMTP jobs; saved-candidate scope and duplicate prevention checked on isolated MySQL. Further browser/download checks stopped at the user's request.
- [x] Align HR rights: only HR Head/Super Admin manages staff accounts, teams and designations; HR Executive retains attendance, leave, payroll, documents and offer letters. Alternate hierarchy mutations blocked; isolated MySQL checks passed.
- [x] Provide the existing all-additive-tables.sql import file at the user's request; no new tables are required for offer delivery when existing offer_letters and mail jobs are present.
- [ ] Hosted offer PDF/email and HR-rights activation waits on GitHub → Hostinger redeploy; live inbox delivery and download remain unverified, and the user requested no further checks.

## Current mail repair
- [x] Fix Gmail/Workspace company-address SMTP defaults and automatically dispatch persisted HR/CRM event mail; 34 focused tests pass, including real isolated MySQL HR event delivery/readback, duplicate prevention and output-only runtime packaging. SMTP transport is substituted in tests; no inbox receipt is claimed.
- [x] Verify Forgot password immediate sending and pending mail recovery through the repaired dispatcher on isolated MySQL; staff/customer reset, expiry, session revocation and one-time links pass.
- [ ] Hosted HR/event and Forgot password inbox receipt: waits on GitHub → Hostinger redeploy and the user's private replacement Google App Password. No new SQL is needed for this repair when the existing mail-job table is present.
- [x] Super Admin "Mail queue" screen on Hostinger: shows SMTP settings reachability, waiting/sent/failed counts and the 40 newest event mails, with one click to retry permanently failed jobs; no new SQL beyond the existing mail-job table.

## Hostinger and MySQL migration
- [x] Move the CRM code into this project for GitHub-based Hostinger deployment; the Cloud CRM stays in its own project. Hostinger build (`npm run build:hostinger`, node-server) builds and starts; 101 automated checks pass, 65 database checks skipped without a test MySQL.
- [x] Customer invitation login and project portal pass on a real MySQL test database (fixed missing join date on customer accounts). Hosted check after redeploy still pending.
- [ ] Current continuation: customer email-invitation login, project-scoped MySQL portal and private document reads; keep remaining portal issues/site reports and HR migration open until implemented and verified.
- [x] Step 4H: final execution handover with customer changes/approval and database-guarded closure; all 140 Hostinger checks pass on isolated MySQL. Browser customer changes persist on desktop/mobile; acceptance verified in database tests, not browser (temporary test environment expired). Hosted import, redeployment and actual SMTP remain pending.
- [x] Current continuation: independent customer quotation sending, token-protected public review and printable documents; 53 focused database/account/packaging checks passed. Real isolated MySQL customer approval/readback and printable documents exercised through browser; Hostinger deployment/SMTP delivery remain unverified. Payments are the next implementation slice.
- [x] Fix employee delete in Settings on Hostinger: removes access, signs the employee out, keeps past records.
- [ ] User asked to finish all remaining migration phases (3B payments, 4 projects/portal, 5 HR/files/jobs); continue phase by phase.
- [x] Correct misleading missing-table reporting with allowlisted login/lead/quotation groups; add repeatable additive login setup SQL and documented recovery. Actual hosted import/database selection is pending on the user's hosting account.
- [x] Phase 3A: Hostinger internal quotation drafts, immutable revisions, exact totals/parts, server 48-hour expiry, GST-off and above-5% review holds, Head decisions and no customer-token exposure; 36 focused checks pass including real isolated MySQL, synthetic browser draft/readback/review passes and preview compilation is clean. Hosted schema import/redeployment remains pending.
- [x] Implement Phase 2 public enquiries, private MySQL attachments, independent SMTP event jobs and secret-authenticated stale-alert scheduling; 39 focused checks pass. Browser submission/reference and lead/activity readback pass using synthetic responses, not the user's hosted data. Hostinger activation and actual email delivery remain blocked on additive schema import, redeployment, SMTP settings and scheduler configuration.
- [x] Add Hostinger lead desk CRUD, assignment, duplicate-to-original-owner routing, atomic activity/follow-up, scoped timeline/audit, required closure reason and admin reopening/deletion; 31 checks pass including real temporary MariaDB concurrency/rollback tests. Synthetic browser create/activity/timeline readback passes; actual Hostinger verification is pending.
- [x] Translate located Hindi pop-up instructions and Hostinger setup/login/pending messages into English; user preference saved.
- [x] Diagnose Hostinger account failure as database-login rejection through safe diagnostic reporting; user reports completing the credential/setup correction, but hosted onboarding has not been independently verified.
- [x] Fix Hostinger production-install bootstrap and Vite/esbuild dependency conflict from the uploaded build log; 19 focused checks pass, npm dependency dry-run succeeds without bypass flags, and preview compilation is clean. Hostinger redeployment remains pending.
- [x] Fix the latest Hostinger build log: remove the testing-package peer conflict, let `npm run build` select the Node server when `CRM_BACKEND=hostinger`, and keep `npm run build:hostinger` explicit. Seven build checks pass; both build paths, the Node entry and a local HTTP start return successfully. Hosted redeploy remains pending.
- [x] Fix Hostinger "Entry file not found" without a panel change: package the configured `scripts/hostinger/start.mjs` launcher inside `.output`, including optional biometric capture and its MySQL driver. Ten focused checks pass and the generated output-only entry returns HTTP 200; hosted redeploy remains pending.
- [x] Fix account-runtime packaging and module-relative discovery for output-only Hostinger deployments; 21 packaging/account/security checks pass and preview compilation is clean.
- [ ] Confirm `/hostinger-setup` on the user's Hostinger deployment after redeploy with `npm run build:hostinger`; awaiting that external deployment, so hosted database connectivity remains unverified.
- [x] Correct deployed Hostinger origin; live canonical-origin requests now pass the origin check and reach account operations without a security bypass.
- [ ] Remove every Lovable Cloud runtime dependency from the Hostinger deployment, including employee creation and password changes; preserve authorization and verify on Hostinger before declaring cutover complete.
- [x] Audit hosting documentation and Cloud dependencies: 101 server functions, 71 RPC calls, direct auth and private storage paths require conversion.
- [ ] Complete the full requested conversion, keeping production unchanged until all migration checks pass.
- [x] Prepare dry-run-first record-import tooling and repeatable inventory of 58 feature paths; exact decimals, references, uniqueness and UTC conversion are validated.
- [x] Prepare isolated password/session/role foundation without switching active login; 20 migration tests pass.
- [x] Prepare isolated execution payment, vendor bids/award and Site Engineer assignment/date modules; active screens remain unchanged and real MySQL integration/concurrency verification is pending.
- [x] Step 1: Hostinger build (CRM_BACKEND=hostinger) uses MySQL for login, session, one-time Super Admin setup, staff directory, employee add and password change; verified end-to-end against a real MariaDB test database (52 checks pass). Not yet verified on the user's Hostinger server.
- [ ] Step 2 hosted activation: import the additive lead-support schema, redeploy, configure independent SMTP and secret-authenticated scheduler, then verify public enquiries/files, lead activities, customer emails and stale alerts on Hostinger; awaiting access/settings on the user's hosting account.
- [x] Current payment slice: Hostinger expiring links, private proofs, Finance assignment/decisions, GST receipts and atomic design/execution finalization integrated; isolated MySQL tests and real database-backed browser customer submission, Finance confirmation/reload and receipt readback pass, mobile no overflow and no page errors. Active Cloud unchanged.
- [ ] Step 3B hosted activation: import additive payment-schema.sql, redeploy and verify hosted payment/SMTP delivery; pending external hosting access. Customer identity provisioning, additional-work quotes, refunds/reconciliation and project-screen stage controls still need implementation.
- [x] Step 4A: Hostinger project list/detail with server-side visibility, money hidden from delivery roles, payment stages, team and linked design/execution projects; 5 real-MySQL checks pass.
- [x] Step 4B: Hostinger project tasks (create within project dates, status, work notes, completion with private JPG/PNG/PDF file); real-MySQL checks pass.
- [x] Step 4C: Hostinger project dates (design team sets completion once, then locked; execution only by assigned Site Engineer).
- [x] Step 4D: Hostinger design handover (team sends private document; customer approves via 14-day private email link: close or request execution quotation).
- [x] Step 4E: Construction Head assigns Site Engineer on Hostinger; engineer then sets execution dates once.
- [x] Step 4F: Super Admin onboards pincode vendors on Hostinger; vendors bid without seeing customer rates; Construction Head compares and fixes one.
- [x] Step 4G: Locked completion dates change on Hostinger only after the customer approves through an expiring email link.
- [x] Step 4I: customer portal logins and remaining portal operations on MySQL (invitations, own projects/documents, issues, site visit reports); isolated MySQL tests pass. Hosted check pending.
- [x] Step 4G: Locked completion dates change on Hostinger only after the customer approves through an expiring email link.
- [x] Step 5: HRMS, teams, permissions, targets, refunds, staff documents, issues, approvals, SLA, reconciliation, settings (company/terms/deliverables/payment QR/vendors), notifications and site visits on MySQL; 189 checks pass on isolated MySQL and the Hostinger build packages.
- [ ] Hosted activation: import `deploy/hostinger/mysql/all-additive-tables.sql` (+ closure trigger if missing), redeploy and check signed-in screens on the live site; waits on the user's Hostinger access.
- [x] Fix HR Dashboard menu opening HRMS instead of the HR work dashboard; verified both HR Head logins in the browser and explained shared HR Head designation setup.
- [x] Fix Super Admin Dashboard opening Lead desk; shared summary reads Hostinger payments/escalations, menu/logo/direct-route and login code checked, 10 landing regressions pass and preview compilation is clean. Signed-in hosted verification awaits GitHub redeploy and access to the user's Hostinger account.
- [x] Password reset by email for staff/customers on Hostinger: 60-minute one-time link, old sessions signed out; 7 database checks and a browser request/reset/sign-in run pass. Real email delivery needs Hostinger SMTP settings and the new table import.
- [x] Prepare independent transactional account creation/password changes, shared phone validation, same-origin account handler and durable MySQL throttling; 34 focused checks pass. Handler mounting, identity import and UI integration still pending.
- [ ] Prepare a separate Hostinger Node.js deployment target without switching the live CRM.
- [x] Prepare isolated Node build/start commands, structural baseline for 46 tables, MySQL connection checker and transaction helper; seven focused tests passed.
- [ ] Verify Node output and MySQL connectivity on Hostinger staging (private MySQL settings saved; read-only connection attempt refused, so Hostinger network/database access must be corrected before hosted verification).
- [ ] Implement MySQL schema, authenticated data access and transactional business operations with existing privacy rules.
- [ ] Migrate login identities, CRM records and private uploaded files; configure email and scheduled jobs.
- [ ] Verify role-wise flows on Hostinger before changing the live domain (requires Hostinger setup and data exports).

## Construction assignment and vendors
- [ ] Restrict execution assignment to Construction Head and dates to assigned Site Engineer, with database enforcement and locked dates.
- [ ] Add Super Admin vendor onboarding and pincode-matched rate-free vendor quotation desk.
- [ ] Complete requested vendor portal: customer name/items only, own rates submission and Construction Head bid comparison.
- [ ] Add private vendor bids, Head comparison/selection and hide awarded projects from other vendors.
- [ ] Verify vendor/date access and primary screens.

- [x] Restore designer/Head contacts and handover attribution in customer project teams, including the originating design team for execution projects; five team/contact tests passed and preview compilation clean (live publish pending).

## Execution flow hardening
- [x] Queue execution projects until Construction Head is configured; automatically assign waiting projects afterward (Head account supplied later by user).
- [x] Make execution finalization atomic and retry-safe, including payment stages and assignment history.
- [x] Protect delivery-team payment amounts at the data-access boundary while retaining stage statuses and requests.
- [x] Add final execution document, customer sign-off, dues/task/issue checks and closing email.
- [x] Verify regressions, access controls and closing screens: seven tests passed, preview compilation clean, Mohi portal shows distinct final checklist and design handover with no page errors; no final approval/payment submitted against customer data.
- [ ] Configure the actual Construction Head and planned completion date (user will supply/configure Head later; no dummy account created).

- [x] Make both customer projects clearly visible and show the original design handover from the execution project; verified as Mohi with document link, paid execution quotation and no browser errors (live publish pending).

- [x] Prevent execution payments merging into design projects for all customers; regression-test the child-project payment link (two tests passed; live code publish pending).

- [x] Restore Mohi's paid second quotation and execution project in the customer portal; verify payment links and stages (customer-linked records verified; Construction Head setup still pending).

- [x] Employee onboarding: collect personal and professional numbers; show professional contacts and protect personal numbers (validation tests and access policies verified).

- [x] Match the dashboard to the supplied dark navy executive reference with vivid blue framing.
- [x] Verify the signed-in dashboard visually and check for browser errors.
- [x] Send CRM emails through sales@interiorhomeexpert.com.
- [x] Add role-aware HR, sales, project, and payment notification coverage.
- [x] Verify email transport and affected CRM flows.

- [x] Duplicate enquiries allowed; duplicate assigned to original lead owner
- [x] Sync enquiry form service list with services table (Construction Drawings added)
- [x] Quotation validity: auto 48 hours from creation
- [x] Quotation payment option: Total / Parts with auto-generated milestones
- [x] Verify quotation Total/Parts and 48-hour validity end-to-end
- [x] Holiday calendar (HR manages, everyone sees)
- [x] Daily work log for every employee
- [x] Employee document locker (HR uploads, employee sees own)
- [x] Refund / cancellation requests on the finance desk
- [x] Bulk lead transfer + target vs achievement view
- [x] Bulk payment confirm + bank statement CSV match
- [x] Workload balance view for team heads
- [x] Customer payment statement download
- [x] Site Supervision: sirf ek "Site Visit" prefilled row
- [x] Quotation me mandatory "Purpose" select (6 lead-form services)
- [x] Verify site-visit breakdown on customer page + print invoice
- [x] Apons/MRP/Valid Until inputs dialog se hatao (validity backend 48h)
- [x] Site Supervision payment 2 parts: Advance + After visit
- [x] Site Visit payment 50% Advance / 50% After visit
- [x] Site Supervision: Add item button hide

- [x] Quotation: Interior purpose hidden, 3D/2D dropdown items, max 4 parts, editable labels, 30%/40% advance
- [x] GST default on; sales turning it off sends manager request
- [x] Make the customer quotation preview professionally styled with a prominent approval action
- [x] Show the company GST number only when GST is enabled on the quotation
- [x] Use basic Arial typography across the public quotation and printable PDF
- [x] Make company details and payment QR setup easy to find in Settings
- [x] Make quotation payment screenshot upload prominent and clear
- [x] Verify settings and customer quotation upload views (typecheck clean; admin preview sign-in permission was declined)

## 2026-09-23
- [x] Attendance: self check-in / check-out (My HR)
- [x] Attendance: monthly bulk approval (per employee + approve all)
- [x] Salary slip: days paid auto-filled from approved attendance
- [x] Welcome kit email on quotation approval
- [x] Quotation expiry nudge (48h unopened) to the sales person

- [ ] Team-wise SLA rules + escalation dashboard — explain only, awaiting user go-ahead
- [x] Site visit report (notes + photos, customer email, portal)
- [x] Customer portal: hide draft/old revisions, dashboard with left tabs, project + team info, cleaner look
- [x] Project tasks above assignment: start/end date, attachment, date-wise work log (dates locked once saved)
- [x] Task dates must fall within project start and planned completion date
- [x] Assignments and tasks shown in project timeline
- [x] Auto tasks: team can adjust dates (within project dates) then OK to lock
- [x] Interior Designing Only projects auto-get 15 standard tasks
- [x] Interior tasks backfilled for existing project
- [x] Project list clickable → project dashboard with % and tabs

## Execution quotation (after handover)
- [x] Unlimited named payment parts, first 30%, rest auto
- [x] Save draft → head approval (head can edit) → customer
- [x] Customer name/format on execution quote
- [x] Super Admin terms section for handover quotation
- [x] Item name and description shown separately
- [x] GST on/off switch on execution quotation

## Full module move to Hostinger (user request: move every module)
- [x] HR (attendance, leave, reviews, salary, offers, holidays, work logs, documents), teams/designations, permissions, targets, services, refunds on MySQL; 8 database checks pass.
- [ ] Issues (escalations) for team and customer portal, Approvals, SLA board, Reconciliation, My Team manager reassignment, company/terms/deliverables settings, notification bell, personal contacts in Settings.
- [ ] Site visit requests/reports, dashboard finance widgets, payment QR settings.
- [ ] Hosted import of hr-schema.sql and customer-schema.sql, redeploy, verify on Hostinger.

## Salary slips
- [x] Match uploaded payslip: employee ID snapshot, optional cash/bank details, editable earnings/deductions, preview and PDF download. Six rule tests pass; sample-data browser save/download and mobile layout verified. Real MySQL suite skipped without a test database.
- [x] Allow removing unwanted slip fields and rows without deleting employee identity or changing HR permissions.
- [x] Provide additive salary-details-schema.sql and include it in all-additive-tables.sql.
- [ ] Hosted salary activation and real employee readback wait on SQL import and GitHub → Hostinger redeploy; hosted access is unavailable here.

## GitHub → Hostinger auto-deploy
- [ ] User connects GitHub in Project settings → Git (new private repo), then links that repo in Hostinger with auto-deploy on push.

- [x] Social Media & Marketing module — spec in docs/social-media-module-spec.md; tracked below.

## Social Media & Marketing
- [x] Department-scoped assignment, submissions, manager/head review, private files, timeline, calendar and weighted performance are in the code (desk, server module, tables, menu entry).
- [x] Super Admin-only Instagram, YouTube and Facebook API settings, encrypted in Hostinger MySQL, are in the code.
- [x] Continue from here (user request, 15 Dec): add tests for the task lifecycle, permissions, private uploads, reports and encrypted settings; fix what they find.
- [x] Automatic posting: Super Admin on/off switch (off by default), per-platform connection test, queued auto-post jobs for Facebook, Instagram and YouTube, expiring public media link for Instagram, at-most-once sending with a "needs manual check" state, results on the task timeline.
- [x] Employee side (user, 15 Dec): HR onboards Social Media employees through normal HR onboarding (team and its six designations must be available, with reporting to the Manager), and the Head/Manager track each employee's tasks and work. Check both in the running app and build what is missing.
- [x] Visibility (user, 16 Dec): the Social Media module shows only to people onboarded into the Social Media team (plus Super Admin for settings); hide the menu entry and block the page and server actions for everyone else.
- [x] Document hosted activation (table import, SOCIAL_CREDENTIALS_KEY, team/designation setup) in deploy/hostinger/README.md.
- [ ] Hosted activation and one real post per platform wait on the user's Hostinger deployment and real account authorization; never mark an item published before the platform confirms it.

## Import into this project
- [x] Code imported from github-hosting-setup-main.zip; tests pass, Hostinger build and server start verified in the sandbox.
- [x] All 888 Oxlint findings fixed; unit tests, Hostinger tests and the Hostinger build pass.

## Import into the current project (16 Dec)
- [x] Code imported from github-hosting-hub-main.zip and committed; database, logins and files stay on Hostinger.
- [x] All database tests pass on a private MariaDB test database (267 checks); the three outdated salary-slip and payment-settings tests now follow the share-first and QR-upload rules.
- [x] Running-app check on the Hostinger build with a test database: team setup button, HR Add employee into the team, menu visible only to team members, outsider blocked by the server and sent to the dashboard, Manager assigns work and sees team tracking.
- [ ] Hosted: import the new tables, set SOCIAL_CREDENTIALS_KEY, redeploy from the new GitHub repository, then one real post per platform. Waits on the user's Hostinger and real accounts.

## Social Media "Final Structure" picture (user, 16 Dec)
- [x] Videographer position (seven positions) and the "video shoot needed" path: raw footage handed over before the employee starts.
- [x] Assign to several employees, steps, a task to wait for, reference files on the brief.
- [x] Time tracking with pause / resume; deadline extension requests; repeating work; per-employee daily / weekly / monthly targets.
- [x] Media library, task board, month-grid content calendar.
- [x] Reports: department summary, timeline & productivity, approved / published content, per-platform report; server part reads YouTube, Facebook and Instagram figures.
- [x] Hosted instructions in deploy/hostinger/README.md cover the new tables, the Videographer position and the new sections.
- [ ] Platform figures and automatic posting against the real YouTube, Facebook and Instagram accounts: checked only with simulated replies. Waits on the user's real accounts.
- [x] Carousels (Facebook photos, Instagram files), video thumbnails and tags on automatic posts; simulated platform replies only.
- [x] Social Media sections are separate side-menu entries, shown only to the Social Media team and Super Admin; Sales sees none (checked in the running app).

## Import into this project (16 Dec, live-site-to-github-9858fbbd-main.zip)
- [x] Code imported; database, logins and files stay on Hostinger. 66 app tests and 282 Hostinger tests pass on a private MariaDB test database.
- [x] Running-app check with a test database, as Manager, Videographer and Video Editor: assign work with shoot, steps and reference file; shoot and footage handover; start, pause, resume; ordered steps; deadline request and approval; submit; review and approve; Board, Calendar, Media library, Targets & repeats and Reports. Board cards no longer spill out of their column.
- [ ] Hosted: import all-additive-tables.sql again before deploying, set SOCIAL_CREDENTIALS_KEY, press Set up Social Media team again (adds Videographer), redeploy from this project's GitHub repository. Waits on the user's Hostinger.

## 16 Dec follow-up
- [x] User asked for the SQL file to import: copy of all-additive-tables.sql saved to Files as hostinger-all-additive-tables.sql.
- [ ] User imports that file on Hostinger before deploying this code (adds hostinger_social_publish_options). Waits on the user.

## Import into this project (16 Dec, social-media-task-hub-main.zip)
- [x] Code imported; database, logins and files stay on Hostinger.
- [x] Old tests run: 66 app tests and 288 Hostinger tests pass on a private MariaDB test database, after fixing the sign-in details call that crashed for everyone (missing isSocialManager import in accounts.mjs).
- [x] Side menu: 22 sections with their new screens, derived from the flow diagram because the user has no separate list.
- [x] Menu visibility per Super Admin, Head, Manager and Employee, with tests.
- [x] Running-app check of the new menu and screens with a test database.
- [ ] Do not deploy to Hostinger until the menu work above is finished and checked (user, 16 Dec). No new table so far; the SQL file given earlier is enough.

## Social Media menu and dashboards (user, 16 Dec, from the flow diagram)
- [x] 22 side-menu sections with their screens, shown by level (Employee 11, Manager 20, Head 21, Super Admin 22). 74 app tests and 289 Hostinger tests pass; in the running app each level's menu count, every section opening, the fallback for a forbidden address and no menu for Sales were checked.
- [x] HR "Add employee": the seven Social Media job titles show once the Social Media team is chosen, with the reporting head filled in (checked in the running app as HR Head). On Hostinger they appear after Set up Social Media team has been pressed once.
- [x] Each level opens its own dashboard (My / Manager / Head / Super Admin dashboard), and Social Media team members land on it after sign-in. Only the Social Media team is affected; other teams are unchanged (user, 16 Dec).
- [ ] Hosted: redeploy from GitHub only after the user has looked at this; no new table, the SQL file given earlier is enough.

## Import into this project (16 Dec, role-based-menu-upgrade-main.zip)
- [x] Code imported; database, logins and files stay on Hostinger.

## Social Media follows HRMS hierarchy (user, 16 Dec — "gap 1"; the 22 sections and dashboards are not touched)
- [x] Team recognised by the HRMS department ID recorded when Set up Social Media team is pressed, never by name.
- [x] Manager = a designation other designations report to, never a job title; Head = HRMS head of the department.
- [x] A Manager's tasks, files, activity, reports, targets, repeating briefs and assignments limited to their HRMS reporting line; Head whole department; Super Admin everything. Same check for the side menu and every server action.
- [x] Existing database tests updated and new ones added for a Manager refused outside their reporting line.
- [ ] Hosted: after deploying, a Super Admin presses Set up Social Media team once (no new table). Do not deploy to Hostinger before the user has looked at this. Waits on the user.

## Large media uploads (user, 16 Dec — item 2 of the pasted list)
- [x] No fixed 10 MB limit: Super Admin sets limits per kind of file within a server ceiling; free disk space is checked.
- [x] Videos, raw footage, edited work, images and thumbnails upload in pieces and resume after a failure; progress, Cancel, Retry and failure messages on the task window.
- [x] Files kept in a private folder on the server with metadata in MySQL; opened only after a permission check, streamed with range support; expiring links for Instagram stream from the same storage; nothing loads a whole video into memory.
- [x] Tests: 11 database/disk tests and 6 browser-logic tests; running-app check as Editor, Manager and Super Admin with a test database.
- [ ] Hosted: import all-additive-tables.sql again (two new tables) and, if wanted, set HOSTINGER_MEDIA_DIR / SOCIAL_UPLOAD_MAX_MB / SOCIAL_UPLOAD_CHUNK_MB. Uploads against the real Hostinger proxy and disk are unchecked. Waits on the user.

## Real account connections (user, 16 Dec — item 3 of the pasted list)
- [ ] Connect with Google / Facebook / Instagram (OAuth), choose channel / Page / account, token renewal, status with Test, Reconnect and Disconnect.
- [ ] Resumable YouTube upload and Facebook video / Reel upload for large files; Shorts; analytics.

## Gap 8: real account and post analytics (user, 16 Dec)
- [x] The existing reading job also lists each connected account's latest 25 posts (YouTube, Facebook, Instagram), including posts made outside the CRM, without duplicates.
- [x] Social media report: Account & post analytics with views, reach, likes, comments, shares, followers / subscribers and growth, Platform and date filters; Head, Manager and Super Admin only.
- [x] Tests: 345 Hostinger and 80 app tests pass; section used in the running app as Manager with a test database.
- [ ] Hosted: import all-additive-tables.sql again (one new table, hostinger_social_platform_posts). Real Google / Meta replies are unchecked. Waits on the user.

## Import into this project (16 Dec, monthly-work-planner-main.zip)
- [x] Code imported; database, logins and files stay on Hostinger MySQL. No Cloud or Supabase added.

## Gap 9: background jobs (user, 16 Dec)
- [x] Found in the imported code: jobs start with the server (launcher), one-minute timer, scheduler call runs a pass with the private token, nothing repeats after a restart or with two processes. No new table.
- [x] Documentation that was pending: step 18 in deploy/hostinger/README.md, rule in deploy/hostinger/mysql/AGENTS.md, this history.
- [ ] Hosted: confirm the log line "background jobs started (launcher)" after deploy and that Hostinger's cron call answers "jobs":"done". Waits on the user's Hostinger.

## Gap 10: final testing (user, 16 Dec)
- [x] 80 app tests and 348 Hostinger tests (42 files: workflow, HRMS permissions, monthly plan and targets, publishing, analytics, reminders, background jobs, plus all older CRM modules) pass on a private MariaDB test database. Code check: 0 findings. Hostinger build succeeds.
- [x] Packaged build started against the test database: repeating task and overdue reminders created at launch with no request; unchanged after restart; scheduler call refused without the token, accepted with it. all-additive-tables.sql imports twice without error (92 tables with baseline and login tables).
- [x] No errors found, so no code was changed. 22 sections, HRMS hierarchy and screens untouched.
- [ ] Not repeated in this session: the click-through of every screen in a browser (done in the earlier sessions listed above).
- [ ] Pending real tests: real Google / Meta app connection and token renewal, one real post per platform (YouTube video and Short, Facebook, Instagram), large real video upload through Hostinger's proxy and disk, real platform figures, SMTP delivery, background timer and cron on Hostinger. Waits on the user's Hostinger and real accounts.


## Sidebar groups and Manager's Publish (user, 19 Dec)
- [x] Social Media side menu in collapsible groups (Task Management, Approvals, Content & Publishing, Paid Marketing, Planning & Targets, Reports & Analytics, Settings), Dashboard apart, active group opens by itself. All 23 entries, addresses and levels unchanged; 3 new menu tests; used in a running copy on a sample database as Super Admin.
- [x] Social Media Manager and Publish: a Manager now publishes their own approved work too (approval of it still needs the Head; an employee still cannot publish). Right after Approve the Publish button and form show for the Manager. 2 new database tests (380 Hostinger tests pass); both cases used in a running copy as Manager on a sample database.
- [ ] Hosted: redeploy from GitHub so the Manager gets these screens. Waits on the user.
