import { drainLeadEmails } from './lead-email.mjs';

/** Node-only: durable SMTP jobs are processed without an external scheduler. */
export function createEmailDispatcher(pool, send, drain = drainLeadEmails) {
  let active = null;
  let requested = false;
  let stopped = false;
  // Another wake during a drain asks for one more pass; stop() ends the loop.
  const moreWork = () => requested && !stopped;
  const drainUntilIdle = async () => {
    for (;;) {
      requested = false;
      try { await drain(pool, send, 20); }
      catch { console.error('hostinger email: queue-unavailable'); }
      if (!moreWork()) return;
    }
  };
  const wake = () => {
    if (!send || stopped) return Promise.resolve();
    requested = true;
    if (active) return active;
    active = Promise.resolve().then(drainUntilIdle).finally(() => { active = null; });
    return active;
  };
  const timer = send ? setInterval(() => { void wake(); }, 60000) : null;
  timer?.unref?.();
  void wake();
  return {
    wake,
    wrap: (handle) => async (request) => {
      const response = await handle(request);
      // Business transactions commit before any SMTP send starts.
      if (response.ok) void wake();
      return response;
    },
    stop: () => { stopped = true; if (timer) clearInterval(timer); },
  };
}