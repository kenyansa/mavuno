import { createHmac, randomBytes } from 'node:crypto';
import { same } from './crypto.ts';

// Six-digit codes that change every 30 seconds (RFC 6238), as authenticator apps expect.
const STEP_SECONDS = 30;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export const newTotpSecret = (): Buffer => randomBytes(20);
export const stepAt = (ms: number): number => Math.floor(ms / 1000 / STEP_SECONDS);

export function totpCode(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', secret).update(counter).digest();
  const offset = (digest.at(-1) ?? 0) & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** The step a code belongs to, or null. Allows a phone's clock to be 30 seconds out. */
export function matchTotp(secret: Buffer, code: string, now = Date.now()): number | null {
  const current = stepAt(now);
  return [current, current - 1, current + 1].find((step) => same(Buffer.from(totpCode(secret, step)), Buffer.from(code))) ?? null;
}

/** What the QR code says. The app shows the label, so that the person can tell their accounts apart. */
export function totpUri(secret: Buffer, label: string): string {
  const bits = Array.from(secret, (byte) => byte.toString(2).padStart(8, '0')).join('');
  const base32 = (bits.match(/.{5}/g) ?? []).map((five) => ALPHABET[parseInt(five, 2)]).join('');
  return `otpauth://totp/Mavuno:${encodeURIComponent(label)}?secret=${base32}&issuer=Mavuno`;
}
