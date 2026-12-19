import { isIP } from 'node:net';

export const BIOMETRIC_SECURITY_KEY = 'biometric_capture_security';

function parseRule(rule) {
  if (typeof rule !== 'string' || rule.length > 64) return null;
  const [address, prefixText, ...extra] = rule.trim().split('/');
  const version = isIP(address);
  if (!version || extra.length > 0) return null;
  const maximum = version === 4 ? 32 : 128;
  if (prefixText === undefined) return { address, prefix: maximum, version };
  if (!/^\d{1,3}$/.test(prefixText)) return null;
  const prefix = Number(prefixText);
  return prefix <= maximum ? { address, prefix, version } : null;
}

export function normalizeBiometricCidrs(input) {
  if (!Array.isArray(input) || input.length > 20) throw new Error('invalid-biometric-cidr');
  const rules = [...new Set(input.map((value) => typeof value === 'string' ? value.trim() : ''))].filter(Boolean);
  if (rules.length !== input.filter((value) => typeof value === 'string' && value.trim()).length || rules.some((rule) => !parseRule(rule))) {
    throw new Error('invalid-biometric-cidr');
  }
  return rules;
}

function bytes(value) {
  if (isIP(value) === 4) return Buffer.from(value.split('.').map(Number));
  if (isIP(value) !== 6) return null;
  const halves = value.toLowerCase().split('::');
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves[1] ? halves[1].split(':') : [];
  const embedded = right.at(-1)?.includes('.') ? right.pop() : left.at(-1)?.includes('.') ? left.pop() : null;
  const missing = 8 - left.length - right.length - (embedded ? 2 : 0);
  if (halves.length > 2 || missing < 0 || (halves.length === 1 && missing !== 0)) return null;
  const words = [...left, ...Array(missing).fill('0'), ...right].map((part) => parseInt(part || '0', 16));
  if (embedded) {
    const ipv4 = bytes(embedded);
    if (!ipv4) return null;
    words.push(ipv4.readUInt16BE(0), ipv4.readUInt16BE(2));
  }
  if (words.length !== 8 || words.some((word) => !Number.isInteger(word) || word < 0 || word > 65535)) return null;
  const out = Buffer.alloc(16);
  words.forEach((word, index) => out.writeUInt16BE(word, index * 2));
  return out;
}

export function isBiometricIpAllowed(ip, rules) {
  if (!Array.isArray(rules) || rules.length === 0) return true;
  const source = bytes(ip);
  if (!source) return false;
  return rules.some((rule) => {
    const parsed = parseRule(rule);
    if (!parsed) return false;
    const network = bytes(parsed.address);
    if (!network || network.length !== source.length) return false;
    const whole = Math.floor(parsed.prefix / 8);
    const remaining = parsed.prefix % 8;
    if (whole > 0 && !source.subarray(0, whole).equals(network.subarray(0, whole))) return false;
    if (remaining === 0) return true;
    const mask = 0xff << (8 - remaining);
    return (source[whole] & mask) === (network[whole] & mask);
  });
}

export function publicBiometricSecurity(value) {
  const parsed = typeof value === 'string' ? JSON.parse(value) : value ?? {};
  return {
    allowedCidrs: normalizeBiometricCidrs(parsed.allowed_cidrs ?? []),
    // No attendance import/processing exists yet. This remains disabled regardless of raw requests.
    attendanceEnabled: false,
    deviceAuthentication: 'not-verified',
  };
}

export async function readBiometricSecurity(pool) {
  const [rows] = await pool.execute('SELECT value FROM app_settings WHERE `key` = ?', [BIOMETRIC_SECURITY_KEY]);
  return publicBiometricSecurity(rows[0]?.value ?? {});
}
