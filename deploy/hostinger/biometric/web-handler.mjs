import { EventEmitter } from 'node:events';
import { createCaptureInterceptor } from './capture.mjs';

const MAX_BODY = 65536;

/**
 * Serves the biometric capture/bridge from a normal CRM server route, so it works when
 * Hostinger starts .output/server/index.mjs directly. It feeds the same interceptor the
 * custom launcher installs, so HMAC, replay, rate-limit, size and IP-whitelist rules are
 * shared code. When the launcher interceptor is active it answers first and Nitro never
 * sees the request, so a request is never processed twice.
 */
export function createBiometricWebHandler(getPool, env = process.env) {
  const intercept = createCaptureInterceptor(getPool, env);
  return async function handle(request) {
    const url = new URL(request.url);
    const headers = {};
    request.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; });
    const req = Object.assign(new EventEmitter(), {
      method: request.method, url: `${url.pathname}${url.search}`, headers, socket: { remoteAddress: '' }, resume() {},
    });
    let status = 500; let resHeaders = {};
    const finished = new Promise((resolve) => {
      const res = { writeHead(s, h) { status = s; resHeaders = h ?? {}; }, end(text) { resolve(new Response(text ?? '', { status, headers: resHeaders })); } };
      if (!intercept(req, res)) resolve(new Response('Not found', { status: 404 }));
    });
    // Stream the body with the same cap; the interceptor rejects oversized payloads.
    void (async () => {
      let size = 0;
      try {
        if (request.body) {
          for await (const chunk of request.body) {
            size += chunk.length;
            req.emit('data', Buffer.from(chunk));
            if (size > MAX_BODY) break;
          }
        }
      } catch { /* treated as end of body */ }
      req.emit('end');
    })();
    return finished;
  };
}
