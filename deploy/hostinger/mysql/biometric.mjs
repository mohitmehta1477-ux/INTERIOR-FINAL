import { z } from 'zod';
import { staff } from './hr.mjs';
import { BIOMETRIC_SECURITY_KEY, normalizeBiometricCidrs, publicBiometricSecurity, readBiometricSecurity } from '../biometric/security.mjs';

async function superAdmin(pool, token) {
  const actor = await staff(pool, token);
  if (!actor.roles?.includes?.('super_admin')) throw new Error('permission-denied');
}

/** Super Admin only: newest raw machine requests, for protocol verification. */
export async function listBiometricCaptures(pool, token) {
  await superAdmin(pool, token);
  const [rows] = await pool.execute('SELECT id, received_at, method, path, remote_ip, headers_json, body_text, body_base64, body_bytes FROM biometric_raw_requests ORDER BY id DESC LIMIT 100');
  return rows.map((r) => ({ id: String(r.id), receivedAt: r.received_at, method: r.method, path: r.path, remoteIp: r.remote_ip, headers: JSON.parse(r.headers_json || '{}'), bodyText: r.body_text, bodyBase64: r.body_base64, bodyBytes: Number(r.body_bytes) }));
}

export async function getBiometricSecurity(pool, token) {
  await superAdmin(pool, token);
  return readBiometricSecurity(pool);
}

export async function saveBiometricSecurity(pool, token, input) {
  await superAdmin(pool, token);
  const data = z.object({ allowedCidrs: z.array(z.string().max(64)).max(20) }).strict().parse(input);
  const allowedCidrs = normalizeBiometricCidrs(data.allowedCidrs);
  // Attendance and device-specific authentication cannot be enabled before protocol verification.
  const value = { allowed_cidrs: allowedCidrs, attendance_enabled: false, device_authentication: 'not-verified' };
  await pool.execute('INSERT INTO app_settings (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = UTC_TIMESTAMP(6)', [BIOMETRIC_SECURITY_KEY, JSON.stringify(value)]);
  return publicBiometricSecurity(value);
}
