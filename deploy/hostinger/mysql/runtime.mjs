import { createHostingerPool } from './pool.mjs';
import { createDatabaseRateLimiter } from './rate-limit.mjs';
import { createAccountHandler } from './account-handler.mjs';
import {heartbeat,growthJobs} from './growth-jobs.mjs';
import { createLeadMailer } from './lead-email.mjs';
import { createEmailDispatcher } from './email-dispatcher.mjs';
import { drainSocialPublishing } from './social-publishing.mjs';
import { runSocialRecurring } from './social-workflow.mjs';
import { runSocialReminders } from './social-reminders.mjs';
import { refreshSocialAnalytics } from './social-reports.mjs';
import { cleanSocialUploads } from './social-media.mjs';
import { renewSocialTokens } from './social-connect.mjs';
import { runAdsJobs } from './ads.mjs';
import { createBiometricWebHandler } from '../biometric/web-handler.mjs';

import {receive} from './studio-inbox.mjs';
let handler;
let socialQueueDown = false;

/**
 * Node-only entry loaded at request time by /api/hostinger/account when CRM_BACKEND=hostinger.
 * One shared MySQL pool per process; all settings come from private host environment values.
 */
export function getAccountHandler(env = process.env) {
  if (!handler) {
    const origin = env.HOSTINGER_APP_ORIGIN;
    if (!origin) throw new Error('hostinger-origin-not-configured');
    const pool = createHostingerPool(env);
    const sendEmail = createLeadMailer(env);
    const dispatcher = createEmailDispatcher(pool, sendEmail);
    // Social jobs keep all their state in MySQL, so a restart resumes them and two processes cannot repeat one. They start with this
    // handler (at launch, or on the scheduler's first call) and run every minute; the scheduler's call also runs a pass without any login.
    // Due social posts go out on the same one-minute timer; nothing is sent until Super Admin switches posting on.
    const social = createEmailDispatcher(pool, { fetch: globalThis.fetch, origin }, async (db, deps) => {
      // Reported once per outage (for example before the publishing tables are imported), not every minute.
      try { const pass=await drainSocialPublishing(db,deps); socialQueueDown=false; await heartbeat(db,'publishing',pass.enabled?'Sent '+pass.published+' · failed '+pass.failed:'Automatic posting off or key missing'); } catch { if (!socialQueueDown) console.error('hostinger social publishing: queue-unavailable'); socialQueueDown = true; }
      // Repeating briefs create their next task on the same timer; a missing table is reported once, like the queue above.
      try { await runSocialRecurring(db); } catch { if (!socialQueueDown) console.error('hostinger social recurring: unavailable'); }
      // Deadline, overdue and sign-in reminders go into the CRM notifications, each one once.
      try { await runSocialReminders(db); } catch { if (!socialQueueDown) console.error('hostinger social reminders: unavailable'); }
      // Uploads nobody continued for a day are closed and their pieces removed from the disk.
      try { await cleanSocialUploads(db); } catch { if (!socialQueueDown) console.error('hostinger social uploads: cleanup-unavailable'); }
      // Facebook and Instagram sign-ins are renewed about two weeks before they run out, at most once a day each.
      try { await renewSocialTokens(db, { fetch: deps.fetch }); } catch { if (!socialQueueDown) console.error('hostinger social renewal: unavailable'); }
      // Ad campaigns: figures and new ad leads are read back from Meta and Google; nothing is launched or changed here.
      try { await growthJobs(db,deps.fetch); } catch { if(!socialQueueDown)console.error('hostinger growth jobs unavailable'); }
      try { const pass=await runAdsJobs(db, { fetch: deps.fetch }); await heartbeat(db,'ads',pass.ready?'Sync cycle completed':'Check tables'); } catch { if (!socialQueueDown) console.error('hostinger ads: unavailable'); }
      // Platform figures are read back at most every six hours here; Head and Manager can also refresh them from Reports.
      try { await refreshSocialAnalytics(db, { fetch: deps.fetch, minAgeMinutes: 360 }); } catch { if (!socialQueueDown) console.error('hostinger social analytics: unavailable'); }
    });
    const main = dispatcher.wrap(createAccountHandler({ pool, origin, consumeRateLimit: createDatabaseRateLimiter(pool), setupToken: env.HOSTINGER_SETUP_TOKEN ?? '', sendEmail, cronToken: env.HOSTINGER_LEAD_JOB_TOKEN ?? '', runJobs: () => social.wake() }));
    handler=req=>new URL(req.url).pathname==='/api/public/social-webhook'?receive(pool,req,env):main(req);
  }
  return handler;
}

let biometricHandler;
let biometricPool;
/** Biometric capture for standard Nitro startup; only reached when BIOMETRIC_CAPTURE=on. */
export function getBiometricHandler(env = process.env) {
  if (!biometricHandler) {
    biometricHandler = createBiometricWebHandler(() => (biometricPool ??= createHostingerPool(env)), env);
    console.log('biometric capture active (server route)');
  }
  return biometricHandler;
}
