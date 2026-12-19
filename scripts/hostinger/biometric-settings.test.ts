import { describe, expect, it } from "vitest";
// @ts-expect-error Node-only module without types
import { getBiometricSecurity, saveBiometricSecurity } from "../../deploy/hostinger/mysql/biometric.mjs";

const token = "a".repeat(43);

function settingsPool(role: string, inserted: unknown[][], initial = { allowed_cidrs: ["182.69.182.68/32"], attendance_enabled: false }) {
  return {
    execute: async (query: string, params: unknown[]) => {
      if (query.startsWith("SELECT i.id, i.email")) return [[{ id: "actor", email: "actor@example.invalid", full_name: "Actor" }]];
      if (query.startsWith("SELECT role FROM user_roles")) return [[{ role }]];
      if (query.startsWith("SELECT value FROM app_settings")) return [[{ value: JSON.stringify(initial) }]];
      if (query.startsWith("INSERT INTO app_settings")) { inserted.push(params); return [{}]; }
      throw new Error("Unexpected test query");
    },
  };
}

describe("Super Admin biometric security settings", () => {
  it("denies a non-Super Admin whitelist change without writing", async () => {
    const inserted: unknown[][] = [];
    await expect(saveBiometricSecurity(settingsPool("sales_head", inserted), token, { allowedCidrs: [] })).rejects.toThrow("permission-denied");
    expect(inserted).toHaveLength(0);
  });

  it("saves the office CIDR immediately while forcing attendance and device authentication off", async () => {
    const inserted: unknown[][] = [];
    const result = await saveBiometricSecurity(settingsPool("super_admin", inserted), token, { allowedCidrs: ["182.69.182.68/32"] });
    expect(result).toEqual({ allowedCidrs: ["182.69.182.68/32"], attendanceEnabled: false, deviceAuthentication: "not-verified" });
    expect(inserted).toHaveLength(1);
    expect(JSON.parse(String(inserted[0]?.[1]))).toEqual({ allowed_cidrs: ["182.69.182.68/32"], attendance_enabled: false, device_authentication: "not-verified" });
  });

  it("lets Super Admin clear the whitelist for a future network", async () => {
    const inserted: unknown[][] = [];
    const result = await saveBiometricSecurity(settingsPool("super_admin", inserted), token, { allowedCidrs: [] });
    expect(result.allowedCidrs).toEqual([]);
    expect(result.attendanceEnabled).toBe(false);
  });

  it("rejects an invalid network without writing", async () => {
    const inserted: unknown[][] = [];
    await expect(saveBiometricSecurity(settingsPool("super_admin", inserted), token, { allowedCidrs: ["not-an-ip"] })).rejects.toThrow();
    expect(inserted).toHaveLength(0);
  });

  it("allows only Super Admin to read capture security settings", async () => {
    await expect(getBiometricSecurity(settingsPool("team_member", []), token)).rejects.toThrow("permission-denied");
    const adminResult = await getBiometricSecurity(settingsPool("super_admin", []), token);
    expect(adminResult.allowedCidrs).toEqual(["182.69.182.68/32"]);
  });
});
