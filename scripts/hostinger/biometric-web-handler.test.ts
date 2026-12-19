import { describe, expect, it } from "vitest";
// @ts-expect-error Node-only module without types
import { createBiometricWebHandler } from "../../deploy/hostinger/biometric/web-handler.mjs";

const env = { BIOMETRIC_BRIDGE_SECRET: "x".repeat(40) };
const pool = () => { throw new Error("no database in test"); };

describe("biometric receiver on standard Nitro startup", () => {
  it("rejects an unsigned bridge request with 401", async () => {
    const handle = createBiometricWebHandler(pool, env);
    const res = await handle(new Request("http://crm.test/api/public/biometric/bridge", { method: "POST", body: "x=1" }));
    expect(res.status).toBe(401);
    expect(await res.text()).toBe("Unauthorized");
  });
  it("rejects payloads over 64 KB", async () => {
    const handle = createBiometricWebHandler(pool, env);
    const res = await handle(new Request("http://crm.test/api/public/biometric/bridge", { method: "POST", body: "a".repeat(70000) }));
    expect(res.status).toBe(413);
  });
});
