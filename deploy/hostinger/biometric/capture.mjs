/**
 * Node-only biometric capture. Installed by scripts/hostinger/start.mjs only when
 * BIOMETRIC_CAPTURE=on. It records the machine's real requests so the protocol can be
 * verified; it never claims a device is online and never interprets the data.
 *
 * When BIOMETRIC_HOST is set (e.g. bio.example.com), every request to that host is handled
 * here and never reaches the CRM: no login pages, dashboards, auth routes or CRM APIs.
 * The PHP bridge uses BRIDGE_PATH with an HMAC signature; original paths are diagnostics,
 * never routed into the CRM.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { isBiometricIpAllowed, readBiometricSecurity } from './security.mjs';

const APP_PREFIXES = ['/api/', '/_serverFn', '/assets/', '/_build', '/favicon'];
export const CAPTURE_PATH = '/api/public/biometric';
export const BRIDGE_PATH = `${CAPTURE_PATH}/bridge`;
const MAX_BODY = 65536;
const MAX_URI = 1900;
const MAX_ROWS = 2000;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 120;
const BRIDGE_CLOCK_SKEW_MS = 300_000;
const DROP_HEADERS = new Set([
  'cookie', 'set-cookie', 'authorization', 'proxy-authorization', 'x-api-key', 'x-auth-token',
  'x-biometric-signature', 'x-biometric-timestamp', 'x-biometric-original-path',
  'x-biometric-device-ip', 'x-biometric-bridge-key',
]);
const SECRET_KEY = /pass|pwd|token|secret|auth|session|cookie|api[-_]?key/i;
const TEMPLATE_KEY = /tmp|template|finger|biometric|face|palm/i;
// Long unbroken base64/hex runs can be biometric templates; never stored.
const LONG_BLOB = /[A-Za-z0-9+/]{256,}={0,2}|[0-9a-fA-F]{256,}/g;

export function normalizeHost(value) {
  return String(value ?? '').trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
}

/** True when the request is addressed to the dedicated biometric host. */
export function isBiometricHost(headers, env = process.env) {
  const want = normalizeHost(env.BIOMETRIC_HOST);
  return Boolean(want) && normalizeHost(headers.host) === want;
}

/** Machine traffic on the CRM host: the dedicated path, or a non-browser request outside the app's own paths. */
export function shouldCapture(method, url, headers) {
  const path = String(url || '/').split('?')[0];
  if (path === CAPTURE_PATH || path.startsWith(`${CAPTURE_PATH}/`)) return true;
  if (APP_PREFIXES.some((p) => path.startsWith(p))) return false;
  const ua = String(headers['user-agent'] ?? '');
  if (/mozilla|chrome|safari|curl|wget|bot|spider/i.test(ua)) return false;
  return ['GET', 'POST', 'PUT'].includes(String(method).toUpperCase());
}

export function sanitizeHeaders(headers) {
  const out = {};
  for (const [k, v] of Object.entries(headers)) {
    if (DROP_HEADERS.has(k.toLowerCase()) || SECRET_KEY.test(k) || TEMPLATE_KEY.test(k)) continue;
    out[k] = redactText(String(v)).slice(0, 1000);
  }
  return out;
}

/** Redacts secret-looking key=value pairs (query strings and form bodies) and long blobs. */
export function redactText(text) {
  return String(text)
    .replace(/([?&;\s,{"']?)([A-Za-z0-9_.-]*)(["']?\s*[=:]\s*["']?)([^&;\s,"'}]*)/g, (m, pre, key, sep, val) =>
      (SECRET_KEY.test(key) || TEMPLATE_KEY.test(key)) && val ? `${pre}${key}${sep}[redacted]` : m)
    .replace(LONG_BLOB, '[redacted-blob]');
}

/** True when any UTF-16 unit of the text matches, used to spot control characters. */
function hasCharCode(text, matches) {
  for (let i = 0; i < text.length; i += 1) if (matches(text.charCodeAt(i))) return true;
  return false;
}

export function encodeBody(buffer) {
  const text = buffer.toString('utf8');
  const printable = !text.includes('\uFFFD') && !hasCharCode(text, (code) => code <= 8 || (code >= 14 && code <= 31));
  if (printable) return { body_text: redactText(text), body_base64: null };
  // Binary payloads may carry fingerprint templates: keep only size and fingerprint hash.
  return { body_text: `[binary ${buffer.length} bytes sha256=${createHash('sha256').update(buffer).digest('hex')}]`, body_base64: null };
}

export function createRateLimiter(max = RATE_MAX, windowMs = RATE_WINDOW_MS, now = () => Date.now()) {
  const hits = new Map();
  return function allow(key) {
    const t = now();
    const entry = hits.get(key);
    if (!entry || t - entry.start >= windowMs) {
      if (hits.size > 10_000) hits.clear();
      hits.set(key, { start: t, count: 1 });
      return true;
    }
    entry.count += 1;
    return entry.count <= max;
  };
}

function bridgeSignature(secret, timestamp, method, path, query, deviceIp, body) {
  const bodyHash = createHash('sha256').update(body).digest('hex');
  const message = [timestamp, method, path, query, deviceIp, bodyHash].join('\n');
  return createHmac('sha256', secret).update(message).digest('hex');
}

/**
 * Authenticates the PHP bridge without transmitting the shared secret. The signature binds
 * the timestamp, original method/path/query and exact body, and is accepted only once.
 */
export function verifyBridgeRequest(req, body, env = process.env, now = () => Date.now(), replayCache = new Map()) {
  const secret = env.BIOMETRIC_BRIDGE_SECRET ?? '';
  if (secret.length < 32) return { ok: false, status: 503, reason: 'not-configured' };

  const timestamp = String(req.headers['x-biometric-timestamp'] ?? '');
  const signature = String(req.headers['x-biometric-signature'] ?? '').toLowerCase();
  const originalPath = String(req.headers['x-biometric-original-path'] ?? '');
  const url = String(req.url ?? '');
  const query = url.includes('?') ? url.slice(url.indexOf('?') + 1) : '';
  const method = String(req.method ?? '').toUpperCase();
  if (!/^\d{10}$/.test(timestamp) || Math.abs(now() - Number(timestamp) * 1000) > BRIDGE_CLOCK_SKEW_MS) {
    return { ok: false, status: 401, reason: 'timestamp' };
  }
  if (!originalPath.startsWith('/') || originalPath.includes('?') || hasCharCode(originalPath, (code) => code <= 31 || code === 127)) {
    return { ok: false, status: 400, reason: 'path' };
  }
  const originalUrl = `${originalPath}${query ? `?${query}` : ''}`;
  if (originalUrl.length > MAX_URI) return { ok: false, status: 414, reason: 'uri' };
  if (!/^[0-9a-f]{64}$/.test(signature)) return { ok: false, status: 401, reason: 'signature' };

  const deviceIp = String(req.headers['x-biometric-device-ip'] ?? '').trim();
  if (!isIP(deviceIp)) return { ok: false, status: 400, reason: 'device-ip' };
  const expected = bridgeSignature(secret, timestamp, method, originalPath, query, deviceIp, body);
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
    return { ok: false, status: 401, reason: 'signature' };
  }
  const replayKey = `${timestamp}:${signature}`;
  for (const [key, seenAt] of replayCache) {
    if (now() - seenAt > BRIDGE_CLOCK_SKEW_MS) replayCache.delete(key);
  }
  if (replayCache.has(replayKey)) return { ok: false, status: 401, reason: 'replay' };
  if (replayCache.size > 5000) replayCache.clear();
  replayCache.set(replayKey, now());

  return { ok: true, originalUrl, deviceIp };
}

function reply(res, status, text) {
  res.writeHead(status, { 'content-type': 'text/plain', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff' });
  res.end(text);
}

export function createCaptureInterceptor(getPool, env = process.env) {
  let count = 0;
  const allow = createRateLimiter();
  const replayCache = new Map();
  return function intercept(req, res) {
    const dedicated = isBiometricHost(req.headers, env);
    const path = String(req.url || '/').split('?')[0];
    const bridge = path === BRIDGE_PATH;
    if (!dedicated && !bridge && !shouldCapture(req.method, req.url, req.headers)) return false;
    const method = String(req.method).toUpperCase();
    const proxyIp = String(req.headers['x-forwarded-for'] ?? req.socket?.remoteAddress ?? '').split(',')[0].trim().slice(0, 64) || null;
    const bridgeRequired = bridge || (dedicated && (env.BIOMETRIC_BRIDGE_SECRET ?? '').length > 0);
    if (!['GET', 'POST', 'PUT'].includes(method)) { req.resume(); reply(res, 405, 'Method Not Allowed'); return true; }
    if (!allow(`source:${proxyIp ?? 'unknown'}`)) { req.resume(); reply(res, 429, 'Too Many Requests'); return true; }
    if (String(req.url ?? '').length > MAX_URI) { req.resume(); reply(res, 414, 'URI Too Long'); return true; }
    const contentLength = req.headers['content-length'];
    if (contentLength !== undefined && !/^\d+$/.test(String(contentLength))) { req.resume(); reply(res, 400, 'Bad Request'); return true; }
    if (Number(contentLength ?? 0) > MAX_BODY) { req.resume(); reply(res, 413, 'Payload Too Large'); return true; }

    const chunks = []; let size = 0;
    req.on('data', (chunk) => {
      const previous = size;
      size += chunk.length;
      if (size <= MAX_BODY) chunks.push(chunk);
      else if (previous < MAX_BODY) chunks.push(chunk.subarray(0, MAX_BODY - previous));
    });
    req.on('error', () => {});
    req.on('end', async () => {
      if (size > MAX_BODY) { reply(res, 413, 'Payload Too Large'); return; }
      const rawBody = Buffer.concat(chunks);
      let captureUrl = String(req.url);
      let ip = proxyIp;
      if (bridgeRequired) {
        const verified = verifyBridgeRequest(req, rawBody, env, () => Date.now(), replayCache);
        if (!verified.ok) {
          // Never log signatures, paths, bodies, secrets or device identifiers here.
          reply(res, verified.status, verified.status === 503 ? 'Bridge Not Configured' : 'Unauthorized');
          return;
        }
        if (!allow(`device:${verified.deviceIp}`)) { reply(res, 429, 'Too Many Requests'); return; }
        captureUrl = verified.originalUrl;
        ip = verified.deviceIp;
      }
      let pool;
      try {
        pool = getPool();
        if (dedicated || bridge) {
          const security = await readBiometricSecurity(pool);
          if (!isBiometricIpAllowed(ip, security.allowedCidrs)) { reply(res, 403, 'Forbidden'); return; }
        }
      } catch (error) {
        console.error('biometric capture:', error?.code ?? 'settings-read-failed');
        reply(res, 503, 'Service Unavailable');
        return;
      }
      try {
        const body = encodeBody(rawBody);
        await pool.execute('INSERT INTO biometric_raw_requests (method, path, remote_ip, headers_json, body_text, body_base64, body_bytes) VALUES (?,?,?,?,?,?,?)',
          [method.slice(0, 10), redactText(captureUrl).slice(0, 2000), ip, JSON.stringify(sanitizeHeaders(req.headers)), body.body_text, body.body_base64, size]);
        if (++count % 50 === 0) await pool.execute('DELETE FROM biometric_raw_requests WHERE id <= (SELECT m FROM (SELECT MAX(id) - ? m FROM biometric_raw_requests) t)', [MAX_ROWS]);
      } catch (error) { console.error('biometric capture:', error?.code ?? 'store-failed'); }
      // Neutral reply: the real protocol response is unknown until captured requests are reviewed.
      reply(res, 200, 'OK');
    });
    return true;
  };
}
