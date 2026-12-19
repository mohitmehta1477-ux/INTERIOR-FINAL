/**
 * Starts the account service's background jobs (emails, due social posts, repeating tasks, reminders, figures) at launch.
 * Loads the same packaged file the request route loads, so one process keeps one timer. Never stops the server:
 * when the file or a setting is missing, the jobs start with the first request or the scheduler's call instead.
 */
export async function startBackgroundJobs(runtimeUrl, env = process.env, load = (href) => import(href)) {
  if (env.CRM_BACKEND !== 'hostinger') return 'off';
  try {
    const mod = await load(runtimeUrl.href);
    const start = mod.getAccountHandler ?? mod.default?.getAccountHandler;
    if (typeof start !== 'function') throw new Error('missing');
    start(env);
    console.log('background jobs started (launcher)');
    return 'started';
  } catch {
    console.error('background jobs: waiting for the first request');
    return 'waiting';
  }
}
