import { CONTACT_ISSUE } from '@mavuno/shared';
import type { z } from 'zod';
import { ApiFailure } from '../api.ts';

/** Which fields are wrong, and whether that is because of a phone number, email or link (rule G4). */
export type Problems = ReadonlyMap<string, 'invalid' | 'contact'>;

export const NO_PROBLEMS: Problems = new Map();

/** What our own check found, before sending. */
export const foundHere = (error: z.ZodError | undefined): Problems =>
  new Map(error?.issues.map((issue) => [String(issue.path[0]), issue.message === CONTACT_ISSUE ? 'contact' : 'invalid']));

/** What the API found. */
export function foundByApi(error: unknown): Problems {
  if (!(error instanceof ApiFailure)) return NO_PROBLEMS;
  return new Map(error.fields.map((field) => [field, error.code === 'contact_details' ? 'contact' : 'invalid']));
}
