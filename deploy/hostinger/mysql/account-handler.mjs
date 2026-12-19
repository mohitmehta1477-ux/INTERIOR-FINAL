import * as social from './social.mjs';
import { actorKey } from './rate-limit.mjs';
import * as publishing from './social-publishing.mjs';
import * as workflow from './social-workflow.mjs';
import * as reports from './social-reports.mjs';
import { socialInsights } from './social-insights.mjs';
import { socialWorkReport } from './social-work-report.mjs';
import * as monthly from './social-monthly.mjs';
import * as media from './social-media.mjs';
import * as connect from './social-connect.mjs';
import * as ads from './ads.mjs';
import { EXTRA_ACTIONS, EXTRA_ERRORS, runExtraAction } from './account-extra.mjs';
import * as adsConnect from './ads-connect.mjs';
import { socialTeamSetup, createSocialTeam } from './social-team.mjs';
import { z } from 'zod';
import { claimCustomerInvite, inviteProjectCustomer } from './customer-accounts.mjs';
import { requestPasswordReset, completePasswordReset, sendQueuedEmailNow, resetEmailSchema } from './password-reset.mjs';
import { listCustomerProjects, readCustomerProject, customerDocument } from './customer-portal.mjs';
import { createPaymentLink, listPayments, readPaymentLink, submitPaymentProof, readPaymentProof, assignPayment, decidePayment, readReceipt } from './payments.mjs';
import { listProjects, readProject } from './projects.mjs';
import { deleteProject } from './project-delete.mjs';
import { deletePayment } from './payment-delete.mjs';
import { listHandovers, sendHandover, readHandoverFile, readPublicHandover, publicHandoverFile, decidePublicHandover } from './handovers.mjs';
import { listVendorAccounts, createVendorAccount, setVendorActive, vendorOpportunitiesFor, submitBidFor, projectVendorBids, selectVendorFor } from './vendors.mjs';
import { listDateRequests, requestDateChange, readPublicDateRequest, decidePublicDateRequest } from './date-requests.mjs';
import { siteEngineerOptions, assignEngineer } from './execution-team.mjs';
import { datePermission, setProjectDates } from './project-dates.mjs';
import { listTasks, createTask, setTaskStatus, addTaskLog, completeTask, readTaskFile } from './tasks.mjs';
import { sendQuotation, readPublicQuotation, respondPublicQuotation, publicQuotationDocument } from './quotation-delivery.mjs';
import { accountFailure } from './account-errors.mjs';
import * as hr from './hr.mjs';
import { listBiometricCaptures, getBiometricSecurity, saveBiometricSecurity } from './biometric.mjs';
import * as ops from './ops.mjs';
import * as visits from './site-visits.mjs';
import { listServices, quotationSettings, listQuotations, saveQuotationDraft, requestQuotationReview, decideQuotationReview } from './quotations.mjs';
import { listLeads, createLead, updateLead, deleteLead, listActivities, logLeadActivity, listLeadAudit, readLeadFile, listLeadNotifications } from './leads.mjs';
import { submitPublicEnquiry } from './public-enquiry.mjs';
import { drainLeadEmails } from './lead-email.mjs';
import { scanStaleLeads, verifyLeadJobToken } from './lead-alerts.mjs';
import { assertSameOrigin, signIn, signOut, resolveSession } from './auth.mjs';
import { createEmployee, setEmployeePassword, changeOwnPassword, listEmployees, currentUser, listTeam, listDepartments, listDesignations, setupSuperAdmin, removeEmployee, assignPosition } from './accounts.mjs';

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
const tokenFrom = (request) => request.headers.get('cookie')?.split(';').map((v) => v.trim()).find((v) => v.startsWith('__Host-crm_session='))?.slice('__Host-crm_session='.length) ?? '';
const errors = {
  'offer-email-unconfigured': [503, 'Email is not configured on Hostinger. Ask the administrator to check SMTP settings.'],
  'offer-email-missing': [400, 'Save a valid candidate email address before sending.'],
  'offer-body-missing': [400, 'Save the offer letter content before sending.'],
  'offer-email-failed': [409, 'This email failed. Ask Super Admin to retry it from Mail queue.'],
  'visit-head-decides': [403, 'The team head approves site visits instead of requesting them.'],
  'visit-head-only': [403, 'Only the team head or Super Admin can decide this site visit.'],
  'visit-already-decided': [409, 'This site visit request was already decided.'],
  'visit-not-found': [404, 'This site visit is not visible to you.'],
  'visit-not-approved': [409, 'This site visit is not approved by the team head yet, or its report was already sent.'],
  'visit-photo-invalid': [400, 'Attach real PNG, JPG or WEBP photos, up to 10 MB in total.'],
  'qr-file-invalid': [400, 'Upload the QR as a PNG or JPG up to 1 MB.'],
  'issue-file-invalid': [400, 'Attach PNG, JPG, WEBP or PDF files up to 8 MB each.'],
  'issue-customer-only': [403, 'Only the customer can raise an issue on their project.'],
  'issue-not-found': [404, 'This issue is not visible to you.'],
  'issue-closed': [409, 'This issue is already closed by the customer.'],
  'issue-raiser-only': [403, 'Only the customer who raised this issue can confirm it.'],
  'issue-not-resolved': [409, 'Wait for the team to mark this issue resolved first.'],
  'sla-heads-only': [403, 'Only heads and Super Admin can open the SLA board.'],
  'finance-only': [403, 'Only the finance team can open reconciliation.'],
  'reassign-out-of-scope': [403, 'Out of scope — you can only reassign managers inside your own team.'],
  'settings-admin-only': [403, 'Only the Super Admin can change these settings.'],
  'invalid-biometric-cidr': [400, 'Enter valid IPv4 or IPv6 addresses/CIDR ranges, one per line.'],
  'record-not-found': [404, 'This record was not found or you cannot access it.'],
  'record-in-use': [409, 'This record is still used by employees, designations or projects. Move them first.'],
  'name-required': [400, 'A name is required.'],
  'designation-not-found': [404, 'Designation not found.'],
  'department-not-found': [404, 'Team not found.'],
  'designation-team-mismatch': [400, 'That designation belongs to another team.'],
  'employee-role-refused': [403, 'This designation grants a role that cannot be assigned here.'],
  'designation-self-report': [400, 'A designation cannot report to itself.'],
  'designation-sales-levels': [400, 'Sales Managers report to the Sales Head; Sales Executives report to a Sales Manager in the same team.'],
  'designation-sales-head': [409, 'Sales can have only one head designation.'],
  'self-hierarchy-refused': [403, 'You cannot change your own team, designation or reporting head.'],
  'self-role-refused': [403, 'You cannot change your own access roles.'],
  'attendance-approved': [409, 'This attendance is already approved and locked.'],
  'already-checked-in': [409, 'You already checked in today.'],
  'check-in-first': [409, 'Please check in first.'],
  'leave-not-pending': [409, 'Only your own pending leave requests can be cancelled.'],
  'holiday-date-taken': [409, 'A holiday already exists on this date.'],
  'refund-state-refused': [409, 'This refund request has already moved past that step.'],
  'document-file-invalid': [400, 'Upload a PDF, JPG, PNG or WEBP file up to 10 MB.'],
  'password-reset-unavailable': [410, 'This password reset link has expired or has already been used. Please request a new one.'],
  'customer-invite-unavailable': [410, 'This account setup link has expired or has already been used. Please ask the team for a new invitation.'],
  ...EXTRA_ERRORS,
  'ads-marketing-only': [400, 'An ad campaign task must be Marketing work.'],
  'ads-not-ad-task': [409, 'This task is not an ad campaign task.'],
  'ads-edit-refused': [409, 'Only the assigned employee can change the campaign, while the task is in progress and before it is launched.'],
  'ads-incomplete': [400, 'Finish and save the campaign details before submitting it for approval.'],
  'ads-run-refused': [409, 'A campaign is launched, paused or resumed by the Manager who reviews the task, and only after the task is approved.'],
  'ads-ended': [409, 'The end date of this campaign has passed. Ask for a revision with new dates.'],
  'ads-account-missing': [409, 'This ad account is not connected. Ask the Super Admin to connect it in API settings.'],
  'ads-token-missing': [409, 'Save the Google Ads developer token in API settings first.'],
  'ads-image-invalid': [400, 'Choose a JPG or PNG image of up to 8 MB that was uploaded to this task.'],
  'social-transition-refused': [409, 'This action is not allowed at the current task stage.'],
  'social-dates-invalid': [400, 'Enter a deadline after the start, or a future publishing date.'],
  'social-note-required': [400, 'Enter revision feedback.'],
  'social-submission-required': [400, 'Attach the work file and completed units.'],
  'social-quality-required': [400, 'Rate work quality from 1 to 5 before approval.'],
  'social-publication-required': [400, 'Tick at least one platform and enter the real HTTPS published link for each.'],
  'social-file-in-use': [409, 'This file is used by a waiting post or by the ad campaign. Cancel or change that first, then delete the file.'],
  'social-post-text-missing': [409, 'The title, caption and keywords cannot be saved yet. Ask the Super Admin to import the latest database tables.'],
  'social-head-required': [409, 'Assign a different department Head before forwarding.'],
  'social-file-invalid': [400, 'This file is not a valid JPG, PNG, WEBP, PDF, MP4 or MOV, or it is too large to attach this way.'],
  'social-file-too-large': [413, 'This file is larger than the limit the Super Admin has set for its type.'],
  'social-storage-full': [507, 'The server does not have enough free space for this file. Ask the Super Admin to free space on the hosting.'],
  'social-upload-closed': [409, 'This upload was cancelled or has already finished. Choose the file again.'],
  'social-upload-incomplete': [409, 'The file has not fully arrived yet. Press Retry to continue.'],
  'social-file-streamed': [409, 'Open this file from its link.'],
  'social-storage-refused': [400, 'Request refused.'],
  'social-plan-deadline': [400, 'Give every task a deadline inside the chosen month that has not passed yet.'],
  'social-assignee-required': [400, 'Choose at least one employee for this work.'],
  'social-videographer-required': [400, 'Choose the Videographer for the shoot.'],
  'social-shoot-pending': [409, 'This work starts after the Videographer hands over the raw footage.'],
  'social-blocked': [409, 'This work starts after the task it waits on is approved.'],
  'social-subtasks-pending': [409, 'Finish every step before submitting the work.'],
  'social-subtask-order': [409, 'Finish the earlier steps first.'],
  'social-subtask-limit': [409, 'A task can have 30 steps at most.'],
  'social-footage-required': [400, 'Upload the raw footage or enter an HTTPS link to it.'],
  'social-deadline-pending': [409, 'A deadline request is already waiting for a decision.'],
  'social-file-limit': [409, 'This task already has the most files it can hold.'],
  'social-encryption-required': [503, 'Set SOCIAL_CREDENTIALS_KEY on Hostinger before saving private API settings.'],
  'social-credentials-unreadable': [409, 'The saved API settings cannot be read with the current SOCIAL_CREDENTIALS_KEY. Save them again.'],
  'social-publishing-off': [409, 'Automatic posting is switched off. Ask the Super Admin to switch it on in API settings.'],
  'social-account-missing': [409, 'API settings for this platform are not saved yet.'],
  'social-app-missing': [409, 'Save the app ID and secret for this provider first.'],
  'social-connect-expired': [409, 'This sign-in has run out. Press Connect again.'],
  'social-media-unsupported': [400, 'This platform cannot post that file type. Facebook takes JPG, PNG or MP4, Instagram JPG or MP4, YouTube MP4.'],
  'social-carousel-unsupported': [400, 'These files cannot go out together. Facebook takes up to 10 photos in one post, Instagram up to 10 JPG or MP4 files; YouTube takes one video.'],
  'social-thumbnail-unsupported': [400, 'A thumbnail needs a single video and a JPG image (YouTube and Facebook also take PNG).'],
  'social-format-unsupported': [400, 'This platform does not take that kind of post.'],
  'social-format-files': [400, 'The chosen files do not fit this kind of post. An image post takes one image, a video, Short or Reel one MP4, a multi-image post or carousel two to ten files, and a text post no file.'],
  'social-text-required': [400, 'Write the text of the post.'],
  'social-short-too-long': [400, 'A YouTube Short can be at most 3 minutes long. Post this one as a regular video.'],
  'social-short-not-vertical': [400, 'A YouTube Short must be vertical or square. Post this one as a regular video.'],
  'social-tags-invalid': [400, 'Use fewer or shorter tags.'],
  'social-caption-too-long': [400, 'The caption with its tags is too long. Keep it within 2,200 characters.'],
  'social-already-published': [409, 'This task already has a published post on that platform.'],
  'social-publish-in-progress': [409, 'This post is being sent or is already published.'],
  'social-publish-check-first': [409, 'Check the platform first and record whether this post went out.'],
  'permission-denied': [403, 'You cannot perform this action.'],
  'not-signed-in': [401, 'Please sign in again.'],
  'sign-in-refused': [401, 'Email or password is incorrect, or account setup is incomplete.'],
  'request-origin-refused': [403, 'Request refused.'],
  'current-password-refused': [400, 'Current password is incorrect.'],
  'account-already-exists': [409, 'An account already uses this email.'],
  'identity-not-migrated': [409, 'This account still needs its Hostinger login set up.'],
  'employee-email-missing': [400, 'This employee has no email address.'],
  'employee-not-found': [404, 'Employee not found.'],
  'self-delete-refused': [400, 'You cannot delete your own account.'],
  'setup-disabled': [403, 'Login setup is turned off on this server.'],
  'setup-refused': [403, 'Setup code or Super Admin email is incorrect.'],
  'setup-already-done': [409, 'This Super Admin login is already set up. Sign in instead.'],
  'invalid-date-range': [400, 'The start date must not be after the end date.'],
  'date-range-too-long': [400, 'Choose a period of one year or less.'],
  'invalid-phone': [400, 'Please enter a valid 10–13 digit phone number.'],
  'lead-not-found': [404, 'Lead not found or access is not permitted.'],
  'lead-frozen': [403, 'This lead is closed. Only Super Admin can reopen a dead lead.'],
  'lead-stage-refused': [403, 'This stage can only be changed through the required approval or payment workflow.'],
  'lead-reason-required': [400, 'An internal reason is required to close this lead.'],
  'sales-assignment-unavailable': [409, 'No eligible sales employee is configured. Add a sales employee first.'],
  'lead-linked-records': [409, 'This lead has linked quotations or projects and cannot be deleted.'],
  'invalid-enquiry-file': [400, 'Upload a valid PDF, JPG or PNG file no larger than 10 MB.'],
  'quotation-discount-limit': [400, 'The total revision discount cannot exceed 10%.'],
  'quotation-schedule-mismatch': [400, 'Payment parts must match the total and the first part must match the advance.'],
  'quotation-original-discount': [400, 'Discounts are allowed only on quotation revisions.'],
  'quotation-revision-note': [400, 'A revision note is required.'],
  'quotation-not-revisable': [409, 'This quotation cannot be revised or reviewed.'],
  'quotation-not-found': [404, 'Quotation not found.'],
  'quotation-service-unavailable': [400, 'A selected service is no longer available.'],
  'quotation-reviewer-missing': [409, 'Configure a Sales Head or another Super Admin to review this quotation.'],
  'quotation-review-required': [409, 'Complete the required internal approvals before sending this quotation.'],
  'quotation-customer-email-required': [400, 'Add a valid customer email before sending the quotation.'],
  'quotation-link-unavailable': [404, 'This quotation link has expired or is no longer available.'],
  'quotation-feedback-required': [400, 'Please describe the changes you need.'],
  'quotation-decision-recorded': [409, 'A decision has already been recorded for this quotation.'],
  'payment-not-found': [404, 'Payment request not found.'],
  'payment-opened-project': [409, 'This advance payment opened a project. Delete that project to remove this payment with it.'],
  'project-not-found': [404, 'Project not found or not visible to you.'],
  'project-has-execution': [409, 'This project has an execution project. Delete the execution project first.'],
  'task-not-found': [404, 'Task not found.'],
  'sign-in-required': [401, 'Please sign in again.'],
  'active-construction-engineer-required': [409, 'Choose an active Site Engineer from the Construction department.'],
  'construction-head-required': [403, 'Only the Construction Head can assign a Site Engineer.'],
  'date-unchanged': [400, 'Choose a different completion date.'],
  'date-request-pending': [409, 'A date change request is already waiting for the customer.'],
  'date-request-not-found': [404, 'Date change request not found.'],
  'date-request-expired': [410, 'This link has expired. Please ask the team to send a new request.'],
  'date-request-decided': [409, 'This request has already been decided.'],
  'date-request-stale': [409, 'The project dates changed after this request. Please ask the team for a new request.'],
  'vendor-not-found': [404, 'Vendor not found.'],
  'quotation-not-open': [409, 'This project is not open for your rates.'],
  'fill-every-item-rate': [400, 'Enter a rate for every item.'],
  'invalid-item-rate': [400, 'Enter a valid rate above zero for every item.'],
  'invalid-item-quantity': [400, 'An item on this quotation has an invalid quantity.'],
  'vendor-already-fixed': [409, 'A vendor is already fixed for this project.'],
  'matching-active-bid-required': [409, 'Choose an active vendor who has submitted rates for this project.'],
  'handover-file-invalid': [400, 'Attach a JPG, PNG or PDF document up to 10 MB.'],
  'execution-handover-pending': [409, 'Final execution handover is not available on the new server yet.'],
  'execution-closure-not-ready': [409, 'Complete all tasks with documents, resolve issues, clear dues, configure the Construction Head and set the completion date before final handover.'],
  'execution-closure-setup-required': [409, 'Import the final execution closure protection SQL on Hostinger before sending the handover.'],
  'handover-decision-invalid': [400, 'Final execution handover cannot request another execution quotation.'],
  'handover-changes-required': [400, 'Please describe the changes needed before declining final handover.'],
  'customer-email-required': [409, 'Add the customer email address before sending the handover.'],
  'customer-project-not-ready': [409, 'The project for this payment is not ready yet. Confirm the payment first.'],
  'handover-already-pending': [409, 'A handover is already waiting for the customer.'],
  'handover-already-approved': [409, 'The handover for this project is already approved.'],
  'handover-not-found': [404, 'Handover not found.'],
  'handover-link-expired': [410, 'This handover link has expired. Please ask the team to resend it.'],
  'handover-not-pending': [409, 'This handover has already been decided.'],
  'execution-dates-locked': [409, 'Project dates are already locked.'],
  'valid-date-required': [400, 'Choose valid start and completion dates.'],
  'end-before-start': [400, 'The completion date must be on or after the start date.'],
  'assigned-site-engineer-required': [403, 'Only the assigned Site Engineer can set execution dates.'],
  'project-not-active': [409, 'This project is no longer active.'],
  'task-dates-invalid': [400, 'The end date cannot be before the start date.'],
  'project-end-date-required': [409, 'Set the project planned completion date first.'],
  'task-outside-project-dates': [409, 'Task dates must fall between the project start and planned completion dates.'],
  'task-already-done': [409, 'This task is already completed.'],
  'task-file-invalid': [400, 'Upload a JPG, PNG or PDF file up to 10 MB to complete the task.'],
  'payment-link-unavailable': [404, 'This payment link has expired or is no longer available.'],
  'payment-not-pending': [409, 'This payment is no longer awaiting verification.'],
  'payment-not-confirmed': [409, 'A receipt is available after Finance confirms this payment.'],
  'payment-proof-required': [400, 'Please submit payment details before Finance verification. Online payments require a screenshot.'],
  'invalid-payment-proof': [400, 'Upload a valid PDF, JPG or PNG no larger than 10 MB.'],
  'payment-rejection-note-required': [400, 'A reason is required to reject this payment.'],
  'payment-amount-invalid': [400, 'The payment amount does not match the quotation.'],
  'approved-quotation-required': [409, 'The current quotation must be customer-approved before collecting its advance.'],
  'assigned-finance-required': [403, 'Only authorized Finance staff can verify this request.'],
  'stage-settled-or-mismatch': [409, 'This instalment is already settled or the amount does not match.'],
  'execution-recovery-required': [409, 'This execution payment needs record reconciliation before it can be confirmed.'],
  'payment-recovery-required': [409, 'This payment needs record reconciliation before it can be confirmed.'],
  'original-design-project-required': [409, 'An originating design project is required.'],
  'customer-execution-approval-required': [409, 'Customer execution approval is required before starting execution.'],
  'execution-advance-mismatch': [400, 'The execution advance does not match the approved quotation.'],
};
const publicActions = new Set(['sign-in', 'setup-admin', 'claim-customer-invite', 'request-password-reset', 'complete-password-reset']);

/** Mount on the independent Node target only. Limiter must use durable atomic counters. */
/** How long the scheduler's call waits for the social jobs before answering; the jobs continue either way. */
const JOBS_WAIT_MS = 25000;
export function createAccountHandler({ pool, origin, consumeRateLimit, setupToken = '', sendEmail = null, cronToken = '', socialFetch = globalThis.fetch, runJobs = null }) {
  if (typeof consumeRateLimit !== 'function') throw new Error('durable-rate-limiter-required');
  if (new URL(origin).protocol !== 'https:') throw new Error('https-origin-required');
  return async (request) => {
    let failedAction = 'unknown';
    try {
      const path = new URL(request.url).pathname;
      if (path === '/api/public/hostinger-lead-jobs') {
        if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
        if (!verifyLeadJobToken(request, cronToken)) return json({ error: 'Request refused.' }, 403);
        if (!await consumeRateLimit('jobs:lead-scan')) return json({ error: 'Too many attempts.' }, 429);
        const leads = { ...await scanStaleLeads(pool), email: await drainLeadEmails(pool, sendEmail) };
        // The same call runs one pass of the social jobs (due posts, repeating tasks, reminders, figures) without any login.
        // A long upload keeps running after the reply; the pass never overlaps another one in this process.
        const jobs = !runJobs ? 'off' : await Promise.race([Promise.resolve(runJobs()).then(() => 'done', () => 'failed'), new Promise((resolve) => { setTimeout(resolve, JOBS_WAIT_MS, 'running').unref?.(); })]);
        return json({ ...leads, jobs });
      }
      if (path.startsWith('/api/public/hostinger-social-media/')) {
        // Instagram fetches approved media from here with a two-hour link; nothing else is served.
        if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405, { Allow: 'GET' });
        if (!await consumeRateLimit('public:social-media:global')) return json({ error: 'Too many attempts.' }, 429);
        const source = await publishing.publicSocialMedia(pool, path.split('/')[4] ?? '');
        if (!source) return json({ error: 'Not found.' }, 404);
        return media.socialFileResponse(source, request.headers.get('range'));
      }
      if (path.startsWith('/api/public/hostinger-social-oauth/')) {
        // Google or Meta sends the Super Admin's browser back here after sign-in. The reply is only ever a redirect to
        // the settings screen with a short result word; the one-time code is exchanged on the server and never echoed.
        if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405, { Allow: 'GET' });
        const provider = path.split('/')[4] ?? '';
        if (provider !== 'google' && provider !== 'meta') return json({ error: 'Not found.' }, 404);
        if (!await consumeRateLimit('public:social-oauth:global')) return json({ error: 'Too many attempts.' }, 429);
        const query = new URL(request.url).searchParams;
        const returned = { provider, state: query.get('state'), code: query.get('code'), error: query.get('error') };
        // The same return address serves the ad account sign-in; its one-time value says which of the two this is.
        const location = await adsConnect.completeAdsConnect(pool, tokenFrom(request), returned, { origin, fetch: socialFetch }) ?? await connect.completeSocialConnect(pool, tokenFrom(request), returned, { origin, fetch: socialFetch });
        return new Response(null, { status: 302, headers: { location, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
      }
      if (path.startsWith('/api/hostinger/social-media/')) {
        // A signed-in team member opens or plays a file of a task they may open; it is streamed, never loaded whole.
        if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405, { Allow: 'GET' });
        const site = request.headers.get('sec-fetch-site');
        if (site && site !== 'same-origin' && site !== 'none') return json({ error: 'Request refused.' }, 403);
        const url = new URL(request.url);
        const response = await media.openSocialFile(pool, tokenFrom(request), path.split('/')[4] ?? '', request.headers.get('range'), url.searchParams.has('download'));
        return response ?? json({ error: 'Not found.' }, 404);
      }
      assertSameOrigin(request, origin);
      if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405, { Allow: 'POST' });
      if (path === '/api/hostinger/social-upload') {
        // One piece of a large file: the body goes straight to private disk storage and is never parsed or buffered here.
        const result = await media.receiveSocialChunk(pool, tokenFrom(request), { uploadId: request.headers.get('x-upload-id'), offset: Number(request.headers.get('x-upload-offset')), body: request.body });
        return json(result, result.ok ? 200 : 409);
      }
      const declared = Number(request.headers.get('content-length'));
      const isEnquiry = path === '/api/public/hostinger-enquiry';
      const isQuotation = path === '/api/public/hostinger-quotation';
      const isPayment = path === '/api/public/hostinger-payment';
      const uploadKind = path === '/api/hostinger/account' ? request.headers.get('x-crm-upload') : null;
      const isUpload = uploadKind === 'social' || uploadKind === 'task' || uploadKind === 'handover' || uploadKind === 'employee-document' || uploadKind === 'escalation' || uploadKind === 'site-visit' || uploadKind === 'payment-qr';
      const isHandover = path === '/api/public/hostinger-handover';
      const isDateRequest = path === '/api/public/hostinger-date-request';
      const bodyLimit = isEnquiry ? 28000000 : isPayment || isUpload ? (uploadKind === 'payment-qr' ? 2000000 : 15000000) : 16384;
      if (isEnquiry && !await consumeRateLimit('public:enquiry:global')) return json({ error: 'Too many enquiries. Try again later.' }, 429);
      if (isQuotation && !await consumeRateLimit('public:quotation:global')) return json({ error: 'Too many attempts. Try again later.' }, 429);
      if (isHandover && !await consumeRateLimit('public:handover:global')) return json({ error: 'Too many attempts. Try again later.' }, 429);
      if (isDateRequest && !await consumeRateLimit('public:date-request:global')) return json({ error: 'Too many attempts. Try again later.' }, 429);
      if (isPayment && !await consumeRateLimit('public:payment:global')) return json({ error: 'Too many attempts. Try again later.' }, 429);
      if (declared > bodyLimit) return json({ error: 'Request too large.' }, 413);
      const reader = request.body?.getReader();
      if (!reader) return json({ error: 'Request body required.' }, 400);
      const chunks = [];
      let size = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > bodyLimit) { await reader.cancel(); return json({ error: 'Request too large.' }, 413); }
        chunks.push(value);
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      let input;
    try { input = JSON.parse(new TextDecoder().decode(bytes)); } catch { return json({ error: 'Invalid request.' }, 400); }
      if (isEnquiry) {
        const result = await submitPublicEnquiry(pool, input);
        return json(result, 201);
      }
      if (isDateRequest) {
        const r = z.object({ action:z.enum(['read','decide']),data:z.unknown() }).strict().parse(input);
        return json(r.action === 'read' ? await readPublicDateRequest(pool,r.data) : await decidePublicDateRequest(pool,r.data));
      }
      if (isHandover) {
        const h = z.object({ action:z.enum(['read','file','decide']),data:z.unknown() }).strict().parse(input);
        if (h.action === 'read') return json(await readPublicHandover(pool,h.data));
        if (h.action === 'file') return json({ file:await publicHandoverFile(pool,h.data) });
        return json(await decidePublicHandover(pool,h.data,origin));
      }
      if (isQuotation) {
        const publicInput = z.object({ action:z.enum(['read','respond','document']),data:z.unknown() }).strict().parse(input);
        if (publicInput.action === 'read') return json(await readPublicQuotation(pool,publicInput.data));
        if (publicInput.action === 'document') return json(await publicQuotationDocument(pool,publicInput.data));
        return json(await respondPublicQuotation(pool,publicInput.data,origin));
      }
      if (isPayment) {
        const p = z.object({ action:z.enum(['read','submit','receipt']),data:z.unknown() }).strict().parse(input);
        if (p.action === 'read') return json(await readPaymentLink(pool,p.data));
        if (p.action === 'receipt') return json(await readReceipt(pool,p.data));
        return json(await submitPaymentProof(pool,p.data));
      }
      const envelope = z.object({ action: z.enum([...EXTRA_ACTIONS,'ads-campaigns','ads-campaign','ads-save','ads-run','ads-options','ads-report','ads-refresh','ads-accounts','ads-save-token','ads-connect-start','ads-connect-options','ads-connect-choose','ads-disconnect','social-insights','social-work-report','social-upload-limits','social-save-upload-limits','social-upload-start','social-upload-status','social-upload-finish','social-upload-cancel','social-board','social-detail','social-extras','social-work','social-upload','social-planning','social-library','social-reports','social-monthly','social-plan-month','social-activity','social-refresh-analytics','social-analytics','social-create','social-change','social-file','social-accounts','social-save-account','social-publishing','social-set-publishing','social-test-account','social-apps','social-save-app','social-connect-start','social-connect-options','social-connect-choose','social-disconnect','social-queue-publish','social-delete-publication','social-delete-file','social-cancel-publish','social-retry-publish','social-resolve-publish','social-team','social-setup-team','request-password-reset','complete-password-reset','visit-requests','request-site-visit','decide-site-visit','send-visit-report','visit-reports','visit-photo','payment-settings','save-payment-settings','escalations','escalation-events','raise-escalation','add-escalation-files','resolve-escalation','confirm-escalation','escalation-file','my-approvals','sla-board','reconciliation','reassign-manager','company-settings','save-company-settings','save-service-setting','my-permissions','permissions','grant-permission','revoke-permission','save-department','delete-department','save-designation','delete-designation','update-employee','set-roles','assign-position','targets','set-target','save-service','delete-service','attendance','mark-attendance','delete-attendance','punch','approve-attendance','paid-days','leaves','apply-leave','decide-leave','cancel-leave','reviews','save-review','salary-slips','save-salary-slip','delete-salary-slip','offers','my-offers','set-hr-share','save-offer','delete-offer','send-offer-email','holidays','save-holiday','delete-holiday','work-logs','save-work-log','delete-work-log','refunds','create-refund','decide-refund','employee-documents','upload-employee-document','employee-document-file','delete-employee-document','notifications','read-notifications','claim-customer-invite','invite-project-customer','customer-projects','customer-project','customer-document','date-requests','request-date-change','vendors','create-vendor','set-vendor-active','vendor-opportunities','submit-vendor-bid','vendor-bids','select-vendor','site-engineers','assign-site-engineer','handovers','send-handover','handover-file','project-date-permission','set-project-dates','projects','project','delete-project','tasks','create-task','task-status','task-log','complete-task','task-file','payment-link','payments','payment-proof','assign-payment','decide-payment','delete-payment','sign-in', 'setup-admin', 'sign-out', 'session', 'me', 'team', 'departments', 'designations', 'employees', 'create-employee', 'delete-employee', 'set-password', 'change-password', 'leads', 'create-lead', 'update-lead', 'delete-lead', 'activities', 'log-activity', 'lead-audit', 'lead-file', 'lead-notifications', 'email-status', 'mail-queue', 'retry-mail-jobs', 'biometric-captures', 'save-biometric-security', 'services', 'quotation-settings', 'quotations', 'save-quotation-draft', 'request-quotation-review', 'decide-quotation-review', 'send-quotation']), data: z.unknown().optional() }).strict().parse(input);
      failedAction = envelope.action;
      if ((uploadKind === 'social') !== (envelope.action === 'social-change' || envelope.action === 'social-upload') || (uploadKind === 'task') !== (envelope.action === 'complete-task') || (uploadKind === 'handover') !== (envelope.action === 'send-handover') || (uploadKind === 'employee-document') !== (envelope.action === 'upload-employee-document') || (uploadKind === 'escalation') !== (envelope.action === 'raise-escalation' || envelope.action === 'add-escalation-files') || (uploadKind === 'site-visit') !== (envelope.action === 'send-visit-report') || (uploadKind === 'payment-qr') !== (envelope.action === 'save-payment-settings') || (uploadKind && !isUpload)) return json({ error: 'Request refused.' }, 400);
      const token = tokenFrom(request);
      const isPublic = publicActions.has(envelope.action);
      const actor = isPublic ? null : await resolveSession(pool, token);
      if (!isPublic && !actor) return json({ error: 'Please sign in again.' }, 401);
      if (envelope.action === 'claim-customer-invite') {
        if (!await consumeRateLimit('public:customer-claim:global')) return json({ error:'Too many attempts. Try again later.' },429);
        return json(await claimCustomerInvite(pool,envelope.data));
      }
      if (envelope.action === 'request-password-reset') {
        const { email } = resetEmailSchema.parse(envelope.data);
        // Same reply whether or not the email has an account, so the form cannot be used to discover accounts.
        const generic = json({ ok: true });
        if (!await consumeRateLimit('public:password-reset:global') || !await consumeRateLimit(`login:reset:${email}`)) return generic;
        const { eventKey } = await requestPasswordReset(pool, { email }, origin);
        void sendQueuedEmailNow(pool, sendEmail, eventKey);
        return generic;
      }
      if (envelope.action === 'complete-password-reset') {
        if (!await consumeRateLimit('public:password-reset-complete')) return json({ error:'Too many attempts. Try again later.' },429);
        return json(await completePasswordReset(pool, envelope.data));
      }
      if (envelope.action === 'setup-admin') {
        if (!await consumeRateLimit('login:setup-admin')) return json({ error: 'Too many attempts. Try again later.' }, 429);
        return json(await setupSuperAdmin(pool, setupToken, envelope.data));
      }
      // Login keys normalize email; a separate host/proxy network limiter is also required.
      const login = envelope.action === 'sign-in' ? z.object({ email: z.string().trim().email().max(191), password: z.string().min(1).max(1024) }).strict().parse(envelope.data) : null;
      const key = login ? `login:${login.email.toLowerCase()}` : actorKey(actor?.id, envelope.action);
      if (!await consumeRateLimit(key)) return json({ error: login ? 'Too many attempts. Try again later.' : 'CRM request limit reached. Wait up to 15 minutes, then check the task status before retrying.', code: 'crm-rate-limit' }, 429);
      if (login) {
        const result = await signIn(pool, login.email, login.password);
        if (typeof consumeRateLimit.reset === 'function') await consumeRateLimit.reset(key);
        return json({ userId: result.userId }, 200, { 'set-cookie': result.cookie });
      }
      const extra = await runExtraAction(envelope.action, { pool, token, data: envelope.data, fetch: socialFetch });
      if (extra) return json(extra.body, extra.status);
      switch (envelope.action) {
        case 'ads-campaigns': return json(await ads.adCampaigns(pool, token));
        case 'ads-campaign': return json(await ads.adCampaign(pool, token, envelope.data, { origin }));
        case 'ads-save': return json(await ads.saveAdCampaign(pool, token, envelope.data));
        case 'ads-run': return json(await ads.runAdCampaign(pool, token, envelope.data, { origin, fetch: socialFetch }));
        case 'ads-options': return json(await ads.adsOptions(pool, token, envelope.data, { fetch: socialFetch }));
        case 'ads-report': return json(await ads.adsReport(pool, token, envelope.data));
        case 'ads-refresh': return json(await ads.refreshAds(pool, token, { fetch: socialFetch }));
        case 'ads-accounts': return json(await adsConnect.adsAccounts(pool, token, { origin }));
        case 'ads-save-token': return json(await adsConnect.saveDeveloperToken(pool, token, envelope.data));
        case 'ads-connect-start': return json(await adsConnect.startAdsConnect(pool, token, envelope.data, { origin }));
        case 'ads-connect-options': return json(await adsConnect.adsConnectOptions(pool, token, envelope.data));
        case 'ads-connect-choose': return json(await adsConnect.chooseAdsAccount(pool, token, envelope.data));
        case 'ads-disconnect': return json(await adsConnect.disconnectAdsAccount(pool, token, envelope.data, { fetch: socialFetch }));
        case 'social-board': return json(await social.socialBoard(pool,token));
        case 'social-detail': return json(await social.socialDetail(pool,token,envelope.data));
        case 'social-extras': return json(await workflow.socialExtras(pool, token, envelope.data));
        case 'social-work': return json(await workflow.socialWork(pool, token, envelope.data));
        case 'social-upload': return json(await workflow.socialUpload(pool, token, envelope.data), 201);
        case 'social-planning': return json(await workflow.socialPlanning(pool, token));
        case 'social-upload-limits': return json(await media.socialUploadLimits(pool, token));
        case 'social-save-upload-limits': return json(await media.saveSocialUploadLimits(pool, token, envelope.data));
        case 'social-upload-start': return json(await media.startSocialUpload(pool, token, envelope.data), 201);
        case 'social-upload-status': return json(await media.socialUploadStatus(pool, token, envelope.data));
        case 'social-upload-finish': return json(await media.finishSocialUpload(pool, token, envelope.data), 201);
        case 'social-upload-cancel': return json(await media.cancelSocialUpload(pool, token, envelope.data));
        case 'social-library': return json(await reports.socialLibrary(pool, token));
        case 'social-reports': return json(await reports.socialReports(pool, token));
        case 'social-monthly': return json(await monthly.socialMonthly(pool, token, envelope.data));
        case 'social-plan-month': return json(await monthly.planSocialMonth(pool, token, envelope.data), 201);
        case 'social-activity': return json(await reports.socialActivity(pool, token));
        case 'social-insights': return json(await socialInsights(pool, token, envelope.data));
        case 'social-work-report': return json(await socialWorkReport(pool, token, envelope.data));
        case 'social-analytics': return json(await reports.socialAnalytics(pool, token, envelope.data));
        case 'social-refresh-analytics': return json(await reports.requestSocialAnalytics(pool, token, { fetch: socialFetch }));
        case 'social-create': return json(await social.createSocialTask(pool,token,envelope.data),201);
        case 'social-change': return json(await social.changeSocialTask(pool,token,envelope.data));
        case 'social-file': return json({file:await social.socialFile(pool,token,envelope.data)});
        case 'social-accounts': return json(await social.socialAccounts(pool,token));
        case 'social-save-account': return json(await social.saveSocialAccount(pool,token,envelope.data));
        case 'social-team': return json(await socialTeamSetup(pool, token));
        case 'social-setup-team': return json(await createSocialTeam(pool, token));
        case 'social-publishing': return json(await publishing.socialPublishing(pool, token, envelope.data));
        case 'social-set-publishing': return json(await publishing.setSocialPublishing(pool, token, envelope.data));
        case 'social-test-account': return json(await publishing.testSocialAccount(pool, token, envelope.data, { fetch: socialFetch }));
        case 'social-apps': return json(await connect.socialApps(pool, token, { origin }));
        case 'social-save-app': return json(await connect.saveSocialApp(pool, token, envelope.data));
        case 'social-connect-start': return json(await connect.startSocialConnect(pool, token, envelope.data, { origin }));
        case 'social-connect-options': return json(await connect.socialConnectOptions(pool, token, envelope.data));
        case 'social-connect-choose': return json(await connect.chooseSocialAccount(pool, token, envelope.data));
        case 'social-disconnect': return json(await connect.disconnectSocialAccount(pool, token, envelope.data, { fetch: socialFetch }));
        case 'social-queue-publish': case 'social-retry-publish': {
          const queue = envelope.action === 'social-queue-publish' ? publishing.queueSocialPublish : publishing.retrySocialPublish;
          const result = await queue(pool, token, envelope.data);
          if (runJobs) void Promise.resolve().then(() => runJobs()).catch(() => console.error('hostinger publishing: wake failed'));
          return json(result);
        }
        case 'social-delete-file': return json(await media.deleteSocialFile(pool, token, envelope.data));
        case 'social-delete-publication': return json(await publishing.deleteSocialPublication(pool, token, envelope.data));
        case 'social-cancel-publish': return json(await publishing.cancelSocialPublish(pool, token, envelope.data));
        case 'social-resolve-publish': return json(await publishing.resolveSocialPublish(pool, token, envelope.data));
        case 'visit-requests': return json(await visits.listVisitRequests(pool, token, envelope.data));
        case 'request-site-visit': return json(await visits.requestSiteVisit(pool, token, envelope.data), 201);
        case 'decide-site-visit': return json(await visits.decideSiteVisit(pool, token, envelope.data));
        case 'send-visit-report': return json(await visits.sendVisitReport(pool, token, envelope.data), 201);
        case 'visit-reports': return json(await visits.listVisitReports(pool, token, envelope.data));
        case 'visit-photo': return json({ file: await visits.visitPhoto(pool, token, envelope.data) });
        case 'escalations': return json(await ops.listEscalations(pool, token, envelope.data));
        case 'escalation-events': return json(await ops.listEscalationEvents(pool, token, envelope.data));
        case 'raise-escalation': return json(await ops.raiseEscalation(pool, token, envelope.data), 201);
        case 'add-escalation-files': return json(await ops.addEscalationFiles(pool, token, envelope.data));
        case 'resolve-escalation': return json(await ops.resolveEscalation(pool, token, envelope.data));
        case 'confirm-escalation': return json(await ops.confirmEscalation(pool, token, envelope.data));
        case 'escalation-file': return json({ file: await ops.escalationFile(pool, token, envelope.data) });
        case 'my-approvals': return json(await ops.listMyApprovals(pool, token));
        case 'sla-board': return json(await ops.getSlaBoard(pool, token));
        case 'reconciliation': return json(await ops.getReconciliation(pool, token));
        case 'reassign-manager': return json(await ops.reassignTeamManager(pool, token, envelope.data));
        case 'company-settings': return json(await ops.getQuotationSettings(pool, token));
        case 'save-company-settings': return json(await ops.saveQuotationSettings(pool, token, envelope.data));
        case 'save-service-setting': return json(await ops.saveServiceSetting(pool, token, envelope.data));
        case 'payment-settings': return json(await ops.getPaymentSettings(pool, token));
        case 'save-payment-settings': return json(await ops.savePaymentSettings(pool, token, envelope.data));
        case 'biometric-captures': return json({ captures: await listBiometricCaptures(pool, token), security: await getBiometricSecurity(pool, token) });
        case 'save-biometric-security': return json(await saveBiometricSecurity(pool, token, envelope.data));
        case 'mail-queue': return json(await ops.getMailQueue(pool, token, Boolean(sendEmail)));
        case 'retry-mail-jobs': return json(await ops.retryMailJobs(pool, token));
        case 'my-permissions': return json({ permissions: await hr.listMyPermissions(pool, token) });
        case 'permissions': return json({ permissions: await hr.listPermissions(pool, token) });
        case 'grant-permission': return json(await hr.grantPermission(pool, token, envelope.data));
        case 'revoke-permission': return json(await hr.revokePermission(pool, token, envelope.data));
        case 'save-department': return json(await hr.saveDepartment(pool, token, envelope.data));
        case 'delete-department': return json(await hr.deleteDepartment(pool, token, envelope.data));
        case 'save-designation': return json(await hr.saveDesignation(pool, token, envelope.data));
        case 'delete-designation': return json(await hr.deleteDesignation(pool, token, envelope.data));
        case 'update-employee': return json(await hr.updateEmployee(pool, token, envelope.data));
        case 'set-roles': return json(await hr.setRoles(pool, token, envelope.data));
        case 'assign-position': return json(await assignPosition(pool, token, envelope.data));
        case 'targets': return json({ targets: await hr.listTargets(pool, token, envelope.data) });
        case 'set-target': return json(await hr.setTarget(pool, token, envelope.data));
        case 'save-service': return json(await hr.saveService(pool, token, envelope.data));
        case 'delete-service': return json(await hr.deleteService(pool, token, envelope.data));
        case 'attendance': return json({ attendance: await hr.listAttendance(pool, token, envelope.data) });
        case 'mark-attendance': return json(await hr.markAttendance(pool, token, envelope.data));
        case 'delete-attendance': return json(await hr.deleteAttendance(pool, token, envelope.data));
        case 'punch': return json(await hr.punch(pool, token, envelope.data));
        case 'approve-attendance': return json(await hr.approveAttendanceMonth(pool, token, envelope.data));
        case 'paid-days': return json(await hr.attendancePaidDays(pool, token, envelope.data));
        case 'leaves': return json({ leaves: await hr.listLeaves(pool, token) });
        case 'apply-leave': return json(await hr.applyLeave(pool, token, envelope.data), 201);
        case 'decide-leave': return json(await hr.decideLeave(pool, token, envelope.data));
        case 'cancel-leave': return json(await hr.cancelLeave(pool, token, envelope.data));
        case 'reviews': return json({ reviews: await hr.listReviews(pool, token, envelope.data) });
        case 'save-review': return json(await hr.saveReview(pool, token, envelope.data));
        case 'salary-slips': return json({ slips: await hr.listSalarySlips(pool, token, envelope.data) });
        case 'save-salary-slip': return json(await hr.saveSalarySlip(pool, token, envelope.data));
        case 'delete-salary-slip': return json(await hr.deleteSalarySlip(pool, token, envelope.data));
        case 'send-offer-email': return json(await hr.sendOfferEmail(pool, token, envelope.data, Boolean(sendEmail)));
        case 'offers': return json({ offers: await hr.listOffers(pool, token) });
        case 'my-offers': return json({ offers: await hr.listMyOffers(pool, token) });
        case 'set-hr-share': return json(await hr.setHrShare(pool, token, envelope.data));
        case 'save-offer': return json(await hr.saveOffer(pool, token, envelope.data));
        case 'delete-offer': return json(await hr.deleteOffer(pool, token, envelope.data));
        case 'holidays': return json({ holidays: await hr.listHolidays(pool, token) });
        case 'save-holiday': return json(await hr.saveHoliday(pool, token, envelope.data));
        case 'delete-holiday': return json(await hr.deleteHoliday(pool, token, envelope.data));
        case 'work-logs': return json({ logs: await hr.listWorkLogs(pool, token, envelope.data) });
        case 'save-work-log': return json(await hr.saveWorkLog(pool, token, envelope.data), 201);
        case 'delete-work-log': return json(await hr.deleteWorkLog(pool, token, envelope.data));
        case 'refunds': return json({ refunds: await hr.listRefundRequests(pool, token) });
        case 'create-refund': return json(await hr.createRefundRequest(pool, token, envelope.data), 201);
        case 'decide-refund': return json(await hr.decideRefundRequest(pool, token, envelope.data));
        case 'employee-documents': return json({ documents: await hr.listEmployeeDocuments(pool, token, envelope.data) });
        case 'upload-employee-document': return json(await hr.uploadEmployeeDocument(pool, token, envelope.data), 201);
        case 'employee-document-file': return json({ file: await hr.employeeDocumentFile(pool, token, envelope.data) });
        case 'delete-employee-document': return json(await hr.deleteEmployeeDocument(pool, token, envelope.data));
        case 'notifications': return json({ notifications: await hr.listNotifications(pool, token) });
        case 'read-notifications': return json(await hr.markNotificationsRead(pool, token, envelope.data));
        case 'invite-project-customer': return json(await inviteProjectCustomer(pool,token,envelope.data,origin));
        case 'customer-projects': return json(await listCustomerProjects(pool,token));
        case 'customer-project': return json(await readCustomerProject(pool,token,envelope.data));
        case 'customer-document': return json(await customerDocument(pool,token,envelope.data));
        case 'payment-link': return json(await createPaymentLink(pool,token,envelope.data,origin));
        case 'projects': return json(await listProjects(pool,token));
        case 'project': return json(await readProject(pool,token,envelope.data));
        case 'delete-project': return json(await deleteProject(pool,token,envelope.data));
        case 'date-requests': return json(await listDateRequests(pool,token,envelope.data));
        case 'request-date-change': return json(await requestDateChange(pool,token,envelope.data,origin),201);
        case 'vendors': return json({ vendors: await listVendorAccounts(pool,token) });
        case 'create-vendor': return json(await createVendorAccount(pool,token,envelope.data),201);
        case 'set-vendor-active': return json(await setVendorActive(pool,token,envelope.data));
        case 'vendor-opportunities': return json({ opportunities: await vendorOpportunitiesFor(pool,token) });
        case 'submit-vendor-bid': return json(await submitBidFor(pool,token,envelope.data));
        case 'vendor-bids': return json(await projectVendorBids(pool,token,envelope.data));
        case 'select-vendor': return json(await selectVendorFor(pool,token,envelope.data));
        case 'site-engineers': return json(await siteEngineerOptions(pool,token,envelope.data));
        case 'assign-site-engineer': return json(await assignEngineer(pool,token,envelope.data));
        case 'handovers': return json(await listHandovers(pool,token,envelope.data));
        case 'send-handover': return json(await sendHandover(pool,token,envelope.data,origin),201);
        case 'handover-file': return json({ file:await readHandoverFile(pool,token,envelope.data) });
        case 'project-date-permission': return json(await datePermission(pool,token,envelope.data));
        case 'set-project-dates': return json(await setProjectDates(pool,token,envelope.data));
        case 'tasks': return json(await listTasks(pool,token,envelope.data));
        case 'create-task': return json(await createTask(pool,token,envelope.data),201);
        case 'task-status': return json(await setTaskStatus(pool,token,envelope.data));
        case 'task-log': return json(await addTaskLog(pool,token,envelope.data));
        case 'complete-task': return json(await completeTask(pool,token,envelope.data));
        case 'task-file': return json({ file:await readTaskFile(pool,token,envelope.data) });
        case 'payments': return json({ payments:await listPayments(pool,token) });
        case 'payment-proof': return json({ file:await readPaymentProof(pool,token,envelope.data) });
        case 'assign-payment': return json(await assignPayment(pool,token,envelope.data));
        case 'decide-payment': return json(await decidePayment(pool,token,envelope.data,origin));
        case 'delete-payment': return json(await deletePayment(pool,token,envelope.data));
        case 'send-quotation': return json(await sendQuotation(pool,token,envelope.data,origin));
        case 'services': return json({ services: await listServices(pool, token) });
        case 'quotation-settings': return json(await quotationSettings(pool, token));
        case 'quotations': return json({ quotations: await listQuotations(pool, token) });
        case 'save-quotation-draft': return json({ quotation: await saveQuotationDraft(pool, token, envelope.data) }, 201);
        case 'request-quotation-review': return json(await requestQuotationReview(pool, token, envelope.data));
        case 'decide-quotation-review': return json(await decideQuotationReview(pool, token, envelope.data));
        case 'email-status': return json({ configured: Boolean(sendEmail) });
        case 'lead-file': return json({ file: await readLeadFile(pool, token, envelope.data) });
        case 'lead-notifications': return json({ notifications: await listLeadNotifications(pool, token) });
        case 'leads': return json({ leads: await listLeads(pool, token) });
        case 'create-lead': return json({ lead: await createLead(pool, token, envelope.data) }, 201);
        case 'update-lead': return json({ lead: await updateLead(pool, token, envelope.data) });
        case 'delete-lead': return json(await deleteLead(pool, token, envelope.data));
        case 'activities': return json({ activities: await listActivities(pool, token, envelope.data) });
        case 'log-activity': return json({ activity: await logLeadActivity(pool, token, envelope.data) }, 201);
        case 'lead-audit': return json({ entries: await listLeadAudit(pool, token, envelope.data) });
        case 'sign-out': return json({ ok: true }, 200, { 'set-cookie': await signOut(pool, token) });
        case 'session': return json({ user: actor });
        case 'me': return json({ user: await currentUser(pool, token) });
        case 'team': return json({ team: await listTeam(pool, token) });
        case 'departments': return json({ departments: await listDepartments(pool, token) });
        case 'designations': return json({ designations: await listDesignations(pool, token) });
        case 'employees': return json({ employees: await listEmployees(pool, token) });
        case 'create-employee': return json(await createEmployee(pool, token, envelope.data), 201);
        case 'delete-employee': return json(await removeEmployee(pool, token, envelope.data));
        case 'set-password': return json(await setEmployeePassword(pool, token, envelope.data));
        case 'change-password': return json(await changeOwnPassword(pool, token, envelope.data));
        default: return json({ error: 'Invalid action.' }, 400);
      }
    } catch (error) {
      if (error instanceof z.ZodError) return json({ error: error.issues.some((i) => i.message === 'invalid-phone') ? errors['invalid-phone'][1] : error.issues.some((i) => i.message === 'invalid-pincode') ? 'Please enter a valid 6-digit pincode.' : 'Please check the required fields.' }, 400);
      const known = error instanceof Error ? errors[error.message] : null;
      if (known) return json({ error: known[1] }, known[0]);
      if (error && typeof error === 'object' && error.code === 'ER_DUP_ENTRY') return json({ error: 'An account already uses this email.' }, 409);
      // Never return provider errors, connection settings, hashes or submitted credentials.
      const failure = accountFailure(error);
      const safeCode = error && typeof error === 'object' && typeof error.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(error.code) ? error.code : 'none';
      const safeType = error && typeof error === 'object' && typeof error.constructor?.name === 'string' && /^[A-Za-z]{1,40}$/.test(error.constructor.name) ? error.constructor.name : 'unknown';
      const safeAction = failedAction;
      console.error('hostinger account operation:', failure.diagnostic, `action=${safeAction} type=${safeType} code=${safeCode}`);
      return json({ error: failure.message }, 500);
    }
  };
}