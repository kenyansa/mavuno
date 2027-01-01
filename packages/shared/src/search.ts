import { z } from 'zod';
import { daySchema } from './dates.ts';
import { answersSchema, listingDates, MAX_QUANTITY, namesSchema } from './listings.ts';
import { pointSchema, wardPlaceSchema } from './places.ts';
import { recordSchema } from './trust.ts';

const id = z.coerce.number().int().min(1).max(2_147_483_647);
export const searchWardSchema = z.coerce.number().int().min(1).max(32_767);

/** What a buyer looks for. It travels in the address of the page, so everything arrives as text. */
export const searchSchema = z
  .object({
    productId: id,
    /** Where the produce should go. Every product with a distance limit needs it. */
    wardId: searchWardSchema,
    varietyId: id.optional(),
    quantity: z.coerce.number().int().min(1).max(MAX_QUANTITY).optional(),
    unitId: id.optional(),
    /** The days on which the buyer can collect. */
    from: daySchema.optional(),
    to: daySchema.optional(),
  })
  .superRefine((value, context) => {
    if (value.quantity !== undefined && value.unitId === undefined) context.addIssue({ code: 'custom', path: ['unitId'] });
    if (value.from && value.to && value.to < value.from) context.addIssue({ code: 'custom', path: ['to'] });
  });
export type Search = z.output<typeof searchSchema>;

/** Why a result is worth a look. */
export const MATCH_REASONS = ['closest', 'cheapest', 'has_all', 'trusted', 'confirmed'] as const;
export type MatchReason = (typeof MATCH_REASONS)[number];

/** A listing as everyone sees it: no name, no phone number and no pin. */
export const publicListingSchema = z.object({
  id: z.uuid(),
  productId: z.number().int(),
  names: z.object({ product: namesSchema, variety: namesSchema.nullable(), unit: namesSchema }),
  varietyNote: z.string().nullable(),
  unitGrams: z.number().int(),
  pricePerUnitCents: z.number().int(),
  /** What can still be booked. */
  quantityFree: z.number().int(),
  ...listingDates,
  harvestConfirmed: z.boolean(),
  answers: answersSchema,
  notes: z.string().nullable(),
  photoIds: z.array(z.uuid()),
  place: wardPlaceSchema,
  /** The middle of that ward, for the map. Never the farm. */
  wardCentre: pointSchema,
  farmVerified: z.boolean(),
  trustLevel: z.enum(['new', 'verified', 'trusted']),
  /** Of the farmer. */
  record: recordSchema,
});
export type PublicListing = z.infer<typeof publicListingSchema>;

/** The distance is between the centres of two wards, in whole km. */
const distanceKm = z.number().int();
export const matchSchema = publicListingSchema.extend({ distanceKm, reasons: z.array(z.enum(MATCH_REASONS)) });
export type Match = z.infer<typeof matchSchema>;

/** Several harvests near each other that make up the quantity together. */
export const groupSchema = z.object({
  /** False when everything nearby is still less than the buyer needs. */
  enough: z.boolean(),
  /** How much of what was asked for this gives, in the unit that was asked for. */
  quantity: z.number().int(),
  parts: z.array(z.object({ match: matchSchema, units: z.number().int(), cents: z.number().int() })),
  /** One farmer may have several harvests. */
  farmers: z.number().int(),
  totalCents: z.number().int(),
  /** When all of it can be collected in one trip. */
  days: z.object({ from: daySchema, to: daySchema }).nullable(),
});
export type Group = z.infer<typeof groupSchema>;

export const searchResultSchema = z.object({
  /** How many there are. Only the best are sent. */
  total: z.number().int(),
  matches: z.array(matchSchema),
  /** Only when a quantity was asked for, and it takes more than one harvest. */
  group: groupSchema.nullable(),
});
export type SearchResult = z.infer<typeof searchResultSchema>;

export const listingPageSchema = publicListingSchema.extend({
  /** Empty when the visitor has not said where they are. */
  distanceKm: distanceKm.nullable(),
  /** Too far for this product to arrive in good condition. */
  tooFar: z.boolean(),
});
export type ListingPage = z.infer<typeof listingPageSchema>;

export const harvestMapQuerySchema = z.object({ productId: id });

/** Expected harvests by county and week. A county with too few farmers in a week is left out. */
export const harvestMapSchema = z.object({
  fewestFarmers: z.number().int(),
  weeks: z.array(
    z.object({
      /** A Monday. */
      from: daySchema,
      /** The most first. */
      counties: z.array(
        pointSchema.extend({ id: z.number().int(), name: z.string(), farmers: z.number().int(), kg: z.number().int() }),
      ),
    }),
  ),
});
export type HarvestMap = z.infer<typeof harvestMapSchema>;
