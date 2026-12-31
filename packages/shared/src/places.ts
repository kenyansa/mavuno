import { z } from 'zod';
import { optionalPublicText } from './contacts.ts';

export const placeSchema = z.object({ id: z.number().int(), name: z.string() });
export type Place = z.infer<typeof placeSchema>;

/** A ward and what it lies in. */
export const wardPlaceSchema = z.object({
  countyId: z.number().int(),
  constituencyId: z.number().int(),
  wardId: z.number().int(),
  county: z.string(),
  constituency: z.string(),
  ward: z.string(),
});
export type WardPlace = z.infer<typeof wardPlaceSchema>;

export const wardIdSchema = z.number().int().min(1).max(32_767);

/** A point in or very near Kenya. Swapping the two numbers falls outside it. */
export const pointSchema = z.object({
  latitude: z.number().min(-5).max(5.6),
  longitude: z.number().min(33.5).max(42),
});
export type Point = z.infer<typeof pointSchema>;

/** A farm as its own farmer sees it. Nobody else is sent the pin before a deposit. */
export const farmSchema = z.object({
  id: z.uuid(),
  name: z.string().nullable(),
  place: wardPlaceSchema,
  pin: pointSchema.nullable(),
  verified: z.boolean(),
});
export type Farm = z.infer<typeof farmSchema>;

export const saveFarmSchema = z.object({
  name: optionalPublicText(60),
  wardId: wardIdSchema,
  pin: pointSchema.nullable(),
});
export type SaveFarm = z.output<typeof saveFarmSchema>;
