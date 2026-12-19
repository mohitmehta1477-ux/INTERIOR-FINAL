import { access } from 'node:fs/promises';
import { startBackgroundJobs } from './start-jobs.mjs';

const entry = new URL('../../.output/server/index.mjs', import.meta.url);
try {
  await access(entry);
} catch {
  console.error('Node server output is missing. Run npm run build:hostinger in the Hostinger deployment environment.');
  process.exit(1);
}
process.env.HOST ??= '0.0.0.0';
process.env.HOSTINGER_APP_ROOT ??= new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
if (process.env.BIOMETRIC_CAPTURE === 'on') {
  // Records the biometric machine's real requests before the app sees them (protocol verification only).
  const http = await import('node:http');
  const { createCaptureInterceptor } = await import('../../deploy/hostinger/biometric/capture.mjs');
  const { createHostingerPool } = await import('../../deploy/hostinger/mysql/pool.mjs');
  let pool;
  const intercept = createCaptureInterceptor(() => (pool ??= createHostingerPool(process.env)));
  globalThis.__hostingerBiometricInterceptor = true;
  console.log('biometric capture active (launcher)');
  const { EventEmitter } = await import('node:events');
  // http.Server inherits emit from EventEmitter; requests the interceptor does not own continue there.
  http.Server.prototype.emit = function (event, ...args) {
    if (event === 'request' && intercept(args[0], args[1])) return true;
    return EventEmitter.prototype.emit.call(this, event, ...args);
  };
}
await import(entry.href);
// Background jobs start with the server, so nothing waits for the first sign-in after a restart.
await startBackgroundJobs(new URL('../../.output/server/hostinger/account-runtime.cjs', import.meta.url));