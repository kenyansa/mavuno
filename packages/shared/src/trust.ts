import { z } from 'zod';
import { optionalPublicText } from './contacts.ts';

/** How someone has kept to what they agreed. It is shown before a deposit, so it names nobody. */
export const recordSchema = z.object({
  /** Bookings that went as agreed, and those that this person broke. */
  kept: z.number().int(),
  broken: z.number().int(),
  ratings: z.number().int(),
  /** From 1 to 5. Empty without ratings. */
  average: z.number().nullable(),
});
export type TrustRecord = z.infer<typeof recordSchema>;
export const NO_RECORD: TrustRecord = { kept: 0, broken: 0, ratings: 0, average: null };

export const SCORES = [5, 4, 3, 2, 1] as const;
export const rateSchema = z.object({ score: z.number().int().min(1).max(5), comment: optionalPublicText(300) });
export type Rate = z.output<typeof rateSchema>;

/** What others said about someone. Who said it is left out, but the order tells the person. */
export const myRatingsSchema = z.object({
  record: recordSchema,
  ratings: z.array(z.object({ id: z.uuid(), reference: z.string(), score: z.number().int(), comment: z.string().nullable(), createdAt: z.iso.datetime() })),
});
export type MyRatings = z.infer<typeof myRatingsSchema>;
