/** Node-only: private social API settings are sealed with a key that lives only in Hostinger's environment. */
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';

const KEY_SHAPE = /^[a-fA-F0-9]{64}$/;

export const credentialsKeyReady = (env = process.env) => KEY_SHAPE.test(env.SOCIAL_CREDENTIALS_KEY ?? '');

function key(env) {
  const value = env.SOCIAL_CREDENTIALS_KEY ?? '';
  if (!KEY_SHAPE.test(value)) throw new Error('social-encryption-required');
  return Buffer.from(value, 'hex');
}

/** AES-256-GCM; the stored text is "iv.tag.ciphertext", each part base64. */
export function encryptCredentials(value, env = process.env) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(env), iv);
  const sealed = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return [iv.toString('base64'), cipher.getAuthTag().toString('base64'), sealed.toString('base64')].join('.');
}

/** Throws social-credentials-unreadable when the key changed or the stored text was altered. */
export function decryptCredentials(payload, env = process.env) {
  const secret = key(env);
  try {
    const [iv, tag, sealed] = String(payload).split('.').map((part) => Buffer.from(part, 'base64'));
    const decipher = createDecipheriv('aes-256-gcm', secret, iv);
    decipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([decipher.update(sealed), decipher.final()]).toString('utf8'));
  } catch {
    throw new Error('social-credentials-unreadable');
  }
}
