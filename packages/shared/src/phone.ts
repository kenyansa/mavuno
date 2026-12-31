import { z } from 'zod';

/** Turns any usual way of writing a Kenyan mobile number into +254..., or gives null. */
export function normalisePhone(input: string): string | null {
  const digits = input.replaceAll(/[\s().-]/g, '');
  const match = /^(?:\+?254|0)?([17]\d{8})$/.exec(digits);
  return match?.[1] ? `+254${match[1]}` : null;
}

// The second check refuses null, which is what an impossible number becomes.
export const phoneSchema = z.string().max(30).transform(normalisePhone).pipe(z.string());
