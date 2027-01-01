import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';

export interface Keys {
  /** Hashes one-time codes. A plain hash of 6 digits is undone by trying all million. */
  codes: Buffer;
  /** Encrypts values that must be read again later. */
  data: Buffer;
  /** Signs the proof that someone has just entered a correct SMS code. */
  passes: Buffer;
  /** Makes the codes that buyers give to farmers. */
  handover: Buffer;
  /** Hashes ID numbers, so that the same one twice is noticed without reading it. */
  identity: Buffer;
  /** Makes the secret part of the address that M-Pesa calls. */
  callbacks: Buffer;
}

/** One secret to look after, but a separate key for each job. */
export function deriveKeys(secret: string): Keys {
  const derive = (use: string) => Buffer.from(hkdfSync('sha256', Buffer.from(secret, 'base64'), '', `mavuno ${use}`, 32));
  return {
    codes: derive('codes'), data: derive('data'), passes: derive('passes'),
    handover: derive('handover'), callbacks: derive('callbacks'), identity: derive('identity'),
  };
}

export const sha256 = (text: string): Buffer => createHash('sha256').update(text).digest();
export const hmac = (key: Buffer, text: string): Buffer => createHmac('sha256', key).update(text).digest();
export const same = (a: Buffer, b: Buffer): boolean => a.length === b.length && timingSafeEqual(a, b);

/** AES-256-GCM: 12 bytes of nonce, 16 of tag, then the text. */
export function encrypt(key: Buffer, value: unknown): Buffer {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const text = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), text]);
}

export function decrypt(key: Buffer, sealed: Buffer): unknown {
  const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12), { authTagLength: 16 });
  decipher.setAuthTag(sealed.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]).toString('utf8'));
}
