import { describe, expect, it } from "vitest";
import { EventEmitter } from "node:events";
import { createHmac, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
// @ts-expect-error Node-only module without types
import { shouldCapture, sanitizeHeaders, encodeBody, redactText, isBiometricHost, createRateLimiter, createCaptureInterceptor, BRIDGE_PATH } from "../../deploy/hostinger/biometric/capture.mjs";
// @ts-expect-error Node-only module without types
import { isBiometricIpAllowed, normalizeBiometricCidrs, publicBiometricSecurity } from "../../deploy/hostinger/biometric/security.mjs";

function fakeReq(method: string, url: string, headers: Record<string, string>, body = "") {
  const req = Object.assign(new EventEmitter(), { method, url, headers, socket: { remoteAddress: "1.2.3.4" }, resume() {} });
  setTimeout(() => { if (body) req.emit("data", Buffer.from(body)); req.emit("end"); }, 0);
  return req;
}
function fakeRes() {
  let done: ((v: { status: number; body: string }) => void) | undefined;
  const finished = new Promise<{ status: number; body: string }>((r) => (done = r));
  let status = 0;
  return { finished, writeHead(s: number) { status = s; }, end(b: string) { done?.({ status, body: b }); } };
}
function fakePool(onInsert: (params: unknown[]) => void, security?: unknown) {
  return {
    execute: async (query: string, params: unknown[]) => {
      if (query.startsWith("SELECT value FROM app_settings")) return [security === undefined ? [] : [{ value: JSON.stringify(security) }]];
      onInsert(params);
      return [{}];
    },
  };
}
const env = { BIOMETRIC_HOST: "bio.example.com" };

describe("biometric capture", () => {
  it("captures the dedicated path even from a browser", () => {
    expect(shouldCapture("POST", "/api/public/biometric?x=1", { "user-agent": "Mozilla/5.0" })).toBe(true);
  });
  it("captures non-browser machine requests on unknown paths", () => {
    expect(shouldCapture("POST", "/iclock/cdata?SN=ABC", {})).toBe(true);
  });
  it("never captures browser pages or the app's own endpoints on the CRM host", () => {
    expect(shouldCapture("GET", "/dashboard", { "user-agent": "Mozilla/5.0 Chrome" })).toBe(false);
    expect(shouldCapture("POST", "/api/hostinger/account", {})).toBe(false);
  });
  it("drops cookies, authorization and template headers", () => {
    expect(sanitizeHeaders({ cookie: "s", Authorization: "x", "x-session-id": "y", "x-fingerprint-template": "abc", host: "h" })).toEqual({ host: "h" });
  });
  it("never stores binary bodies, only their size and hash", () => {
    const b = encodeBody(Buffer.from([0, 1, 2]));
    expect(b.body_base64).toBeNull();
    expect(b.body_text).toMatch(/^\[binary 3 bytes sha256=/);
  });
  it("redacts passwords, tokens and long template-like blobs", () => {
    expect(redactText("/x?SN=A1&password=abc&token=t")).toBe("/x?SN=A1&password=[redacted]&token=[redacted]");
    expect(redactText("TMP=short-template")).toBe("TMP=[redacted]");
    expect(redactText(`DATA=${"A".repeat(300)}`)).toBe("DATA=[redacted-blob]");
  });
  it("matches only the configured biometric host", () => {
    expect(isBiometricHost({ host: "BIO.example.com:80" }, env)).toBe(true);
    expect(isBiometricHost({ host: "crm.example.com" }, env)).toBe(false);
    expect(isBiometricHost({ host: "bio.example.com" }, {})).toBe(false);
  });
  it("rate limits each address per window", () => {
    let t = 0; const allow = createRateLimiter(2, 1000, () => t);
    expect([allow("a"), allow("a"), allow("a")]).toEqual([true, true, false]);
    t = 1000; expect(allow("a")).toBe(true);
  });
  it("keeps every request on the biometric host away from the CRM, including login pages", async () => {
    const rows: unknown[][] = [];
    const intercept = createCaptureInterceptor(() => fakePool((p) => rows.push(p)), env);
    const res = fakeRes();
    expect(intercept(fakeReq("GET", "/login", { host: "bio.example.com", "user-agent": "Mozilla/5.0" }), res)).toBe(true);
    expect(await res.finished).toEqual({ status: 200, body: "OK" });
    expect(rows).toHaveLength(1);
  });
  it("rejects oversized and unsupported requests on the biometric host without storing", async () => {
    const rows: unknown[] = [];
    const intercept = createCaptureInterceptor(() => fakePool(() => rows.push(1)), env);
    const big = fakeRes();
    intercept(fakeReq("POST", "/x", { host: "bio.example.com", "content-length": "70000" }), big);
    expect((await big.finished).status).toBe(413);
    const del = fakeRes();
    intercept(fakeReq("DELETE", "/x", { host: "bio.example.com" }), del);
    expect((await del.finished).status).toBe(405);
    expect(rows).toHaveLength(0);
  });

  it("rejects an oversized streamed body without storing a truncated request", async () => {
    const rows: unknown[] = [];
    const intercept = createCaptureInterceptor(() => fakePool(() => rows.push(1)), env);
    const res = fakeRes();
    intercept(fakeReq("POST", "/stream", { host: "bio.example.com" }, "A".repeat(65537)), res);
    expect((await res.finished).status).toBe(413);
    expect(rows).toHaveLength(0);
  });
});

const timestamp = () => String(Math.floor(Date.now() / 1000));

describe("authenticated PHP biometric bridge", () => {
  const secret = "bridge-test-secret-that-is-long-enough-123";
  const bridgeEnv = { ...env, BIOMETRIC_BRIDGE_SECRET: secret };

  function signedRequest(method: string, originalPath: string, query: string, body: string, deviceIp = "203.0.113.8") {
    const time = timestamp();
    const bodyHash = createHash("sha256").update(body).digest("hex");
    const signature = createHmac("sha256", secret).update([time, method, originalPath, query, deviceIp, bodyHash].join("\n")).digest("hex");
    return fakeReq(method, `${BRIDGE_PATH}${query ? `?${query}` : ""}`, {
      host: "crm.example.com",
      "x-biometric-timestamp": time,
      "x-biometric-signature": signature,
      "x-biometric-original-path": originalPath,
      "x-biometric-device-ip": deviceIp,
      "user-agent": "device-test",
    }, body);
  }

  it("preserves signed method, original path, query and permitted body while redacting secrets", async () => {
    const rows: unknown[][] = [];
    const intercept = createCaptureInterceptor(() => fakePool((p) => rows.push(p)), bridgeEnv);
    const res = fakeRes();
    intercept(signedRequest("PUT", "/iclock/cdata", "SN=ABC&token=visible", "SN=ABC&password=hidden"), res);
    expect(await res.finished).toEqual({ status: 200, body: "OK" });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.[0]).toBe("PUT");
    expect(rows[0]?.[1]).toBe("/iclock/cdata?SN=ABC&token=[redacted]");
    expect(rows[0]?.[2]).toBe("203.0.113.8");
    expect(rows[0]?.[4]).toBe("SN=ABC&password=[redacted]");
    const headers = JSON.parse(String(rows[0]?.[3]));
    expect(headers["x-biometric-signature"]).toBeUndefined();
    expect(headers["x-biometric-original-path"]).toBeUndefined();
    expect(headers["user-agent"]).toBe("device-test");
  });

  it("rejects an invalid signature and a replay without storing either request", async () => {
    const rows: unknown[] = [];
    const intercept = createCaptureInterceptor(() => fakePool(() => rows.push(1)), bridgeEnv);
    const invalid = fakeReq("POST", BRIDGE_PATH, {
      host: "crm.example.com", "x-biometric-timestamp": timestamp(),
      "x-biometric-signature": "0".repeat(64), "x-biometric-original-path": "/iclock/cdata",
      "x-biometric-device-ip": "203.0.113.8",
    });
    const invalidRes = fakeRes();
    intercept(invalid, invalidRes);
    expect((await invalidRes.finished).status).toBe(401);

    const firstRes = fakeRes();
    intercept(signedRequest("POST", "/iclock/cdata", "SN=ABC", "one"), firstRes);
    expect((await firstRes.finished).status).toBe(200);
    const replayRes = fakeRes();
    intercept(signedRequest("POST", "/iclock/cdata", "SN=ABC", "one"), replayRes);
    expect((await replayRes.finished).status).toBe(401);
    expect(rows).toHaveLength(1);
  });

  it("fails closed when bridge authentication is not configured", async () => {
    const rows: unknown[] = [];
    const intercept = createCaptureInterceptor(() => fakePool(() => rows.push(1)), env);
    const res = fakeRes();
    expect(intercept(fakeReq("POST", BRIDGE_PATH, { host: "crm.example.com", "user-agent": "Mozilla/5.0" }), res)).toBe(true);
    expect((await res.finished).status).toBe(503);
    expect(rows).toHaveLength(0);
  });

  it("requires signed bridge traffic on the dedicated host when a secret is configured", async () => {
    const rows: unknown[] = [];
    const intercept = createCaptureInterceptor(() => fakePool(() => rows.push(1)), bridgeEnv);
    const res = fakeRes();
    intercept(fakeReq("GET", "/login", { host: "bio.example.com", "user-agent": "Mozilla/5.0" }), res);
    expect((await res.finished).status).toBe(401);
    expect(rows).toHaveLength(0);
  });

  it("applies the saved office whitelist without redeployment and allows an empty list", async () => {
    const rows: unknown[] = [];
    const security = { allowed_cidrs: ["182.69.182.68/32"], attendance_enabled: false };
    const intercept = createCaptureInterceptor(() => fakePool(() => rows.push(1), security), bridgeEnv);
    const deniedRes = fakeRes();
    intercept(signedRequest("POST", "/iclock/cdata", "SN=ABC", "denied"), deniedRes);
    expect((await deniedRes.finished).status).toBe(403);
    const allowedRes = fakeRes();
    intercept(signedRequest("POST", "/iclock/cdata", "SN=ABC", "allowed", "182.69.182.68"), allowedRes);
    expect((await allowedRes.finished).status).toBe(200);
    expect(rows).toHaveLength(1);
    expect(isBiometricIpAllowed("203.0.113.8", [])).toBe(true);
  });
});

describe("biometric security settings", () => {
  it("accepts the user's initial office IP and rejects another IPv4 address", () => {
    const rules = normalizeBiometricCidrs(["182.69.182.68/32"]);
    expect(isBiometricIpAllowed("182.69.182.68", rules)).toBe(true);
    expect(isBiometricIpAllowed("182.69.182.69", rules)).toBe(false);
  });

  it("validates IPv4 and IPv6 CIDR settings", () => {
    expect(normalizeBiometricCidrs(["10.0.0.0/8", "2001:db8::/32"])).toHaveLength(2);
    expect(() => normalizeBiometricCidrs(["182.69.182.68/99"])).toThrow("invalid-biometric-cidr");
  });

  it("keeps production attendance and unverified device authentication disabled", () => {
    expect(publicBiometricSecurity({ allowed_cidrs: [], attendance_enabled: true, device_authentication: "enabled" })).toEqual({
      allowedCidrs: [], attendanceEnabled: false, deviceAuthentication: "not-verified",
    });
  });

  it("seeds the requested office IP without replacing later Super Admin edits", async () => {
    const sql = await readFile(new URL("../../deploy/hostinger/mysql/biometric-capture-schema.sql", import.meta.url), "utf8");
    expect(sql).toContain("INSERT IGNORE INTO app_settings");
    expect(sql).toContain('{"allowed_cidrs":["182.69.182.68/32"],"attendance_enabled":false}');
  });
});
