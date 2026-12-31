import { z } from 'zod';
import { hmac, same, type Keys } from '../../lib/crypto.ts';

// Proof that this browser has just verified this phone number. A code lasts 5 minutes, which is too
// short to fill in the sign-up form, so the code is swapped for this. Nothing is saved about people who
// never finish.

const passSchema = z.object({ phone: z.string(), until: z.number() });

export function writePass(keys: Keys, phone: string, minutes: number): string {
  const body = Buffer.from(JSON.stringify({ phone, until: Date.now() + minutes * 60_000 })).toString('base64url');
  return `${body}.${hmac(keys.signUp, body).toString('base64url')}`;
}

/** Gives the verified phone number, or null if the pass is false or too old. */
export function readPass(keys: Keys, pass: string): string | null {
  const [body = '', signature = ''] = pass.split('.');
  if (!same(Buffer.from(signature, 'base64url'), hmac(keys.signUp, body))) return null;
  const { phone, until } = passSchema.parse(JSON.parse(Buffer.from(body, 'base64url').toString('utf8')));
  return until > Date.now() ? phone : null;
}
