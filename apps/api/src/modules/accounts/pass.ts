import { z } from 'zod';
import { hmac, same, type Keys } from '../../lib/crypto.ts';

// Proof that this browser has just entered a correct SMS code. That code lasts 5 minutes, which is too
// short to fill in a form or set up an app, so it is swapped for a pass. Nothing is saved about people
// who never finish.

/** What a pass is for, and so what its value is: a phone number to register, a member of staff, or a visitor's cast. */
type Purpose = 'sign-up' | 'staff' | 'demo';

const passSchema = z.object({ purpose: z.string(), value: z.string(), until: z.number() });

export function writePass(keys: Keys, purpose: Purpose, value: string, minutes: number): string {
  const body = Buffer.from(JSON.stringify({ purpose, value, until: Date.now() + minutes * 60_000 })).toString('base64url');
  return `${body}.${hmac(keys.passes, body).toString('base64url')}`;
}

/** Gives the pass's value, or null if it is false, too old, or for something else. */
export function readPass(keys: Keys, purpose: Purpose, pass: string | undefined): string | null {
  const [body = '', signature = ''] = (pass ?? '').split('.');
  if (!same(Buffer.from(signature, 'base64url'), hmac(keys.passes, body))) return null;
  const read = passSchema.parse(JSON.parse(Buffer.from(body, 'base64url').toString('utf8')));
  return read.purpose === purpose && read.until > Date.now() ? read.value : null;
}
