import { z } from 'zod';
import { optionalPublicText } from './contacts.ts';
import { daySchema } from './dates.ts';
import { MAX_QUANTITY, namesSchema } from './listings.ts';
import { pickupSchema } from './orders.ts';
import { wardIdSchema, wardPlaceSchema } from './places.ts';
import { recordSchema } from './trust.ts';

export const REQUEST_STATUSES = ['open', 'fulfilled', 'expired', 'withdrawn'] as const;
export const OFFER_STATUSES = ['pending', 'accepted', 'declined', 'withdrawn', 'expired'] as const;

const id = z.number().int().min(1).max(2_147_483_647);
const quantity = z.number().int().min(1).max(MAX_QUANTITY);
const price = z.number().int().min(1).max(1_000_000_000);

/** What a buyer needs. */
export const saveRequestSchema = z
  .object({
    productId: id,
    /** Empty when any variety will do. */
    varietyId: id.nullable(),
    unitId: id,
    quantity,
    wardId: wardIdSchema,
    neededFrom: daySchema,
    neededBy: daySchema,
    maxPricePerUnitCents: price.nullable(),
    notes: optionalPublicText(300),
  })
  .superRefine((value, context) => {
    if (value.neededBy < value.neededFrom) context.addIssue({ code: 'custom', path: ['neededBy'] });
  });
export type SaveRequest = z.output<typeof saveRequestSchema>;

const requestSchema = z.object({
  id: z.uuid(),
  status: z.enum(REQUEST_STATUSES),
  productId: z.number().int(),
  varietyId: z.number().int().nullable(),
  unitId: z.number().int(),
  names: z.object({ product: namesSchema, variety: namesSchema.nullable(), unit: namesSchema }),
  /** Empty when the unit has no fixed weight, such as a crate. Then only the same unit can be offered. */
  unitGrams: z.number().int().nullable(),
  quantity: z.number().int(),
  place: wardPlaceSchema,
  neededFrom: daySchema,
  neededBy: daySchema,
  maxPricePerUnitCents: z.number().int().nullable(),
  notes: z.string().nullable(),
});

const offerSchema = z.object({
  id: z.uuid(),
  listingId: z.uuid(),
  status: z.enum(OFFER_STATUSES),
  quantity: z.number().int(),
  pricePerUnitCents: z.number().int(),
  valueCents: z.number().int(),
  names: z.object({ product: namesSchema, variety: namesSchema.nullable(), unit: namesSchema }),
  varietyNote: z.string().nullable(),
});

/** An offer as the buyer sees it: no name and no phone number until the deposit is paid. */
export const offerToBuyerSchema = offerSchema.extend({
  unitGrams: z.number().int(),
  /** The ward of the farm. */
  place: wardPlaceSchema,
  /** Between the centres of two wards. */
  distanceKm: z.number().int(),
  /** The days on which it can be collected. */
  harvestFrom: daySchema,
  lastPickupDate: daySchema,
  trustLevel: z.enum(['new', 'verified', 'trusted']),
  record: recordSchema,
});
export type OfferToBuyer = z.infer<typeof offerToBuyerSchema>;

export const myRequestSchema = requestSchema.extend({
  /** Only offers that can still be accepted. */
  offers: z.array(offerToBuyerSchema),
});
export type MyRequest = z.infer<typeof myRequestSchema>;

/** A request as a farmer sees it: where the produce goes, but not who asks. */
export const nearbyRequestSchema = requestSchema.extend({
  distanceKm: z.number().int(),
  /** The farmer's own, that still wait for an answer. */
  myOffers: z.array(offerSchema),
});
export type NearbyRequest = z.infer<typeof nearbyRequestSchema>;

export const makeOfferSchema = z.object({ listingId: z.uuid(), quantity, pricePerUnitCents: price });
export type MakeOffer = z.infer<typeof makeOfferSchema>;

export const acceptOffersSchema = z.object({
  offerIds: z.array(z.uuid()).min(1).max(20).refine((ids) => new Set(ids).size === ids.length),
  pickup: pickupSchema,
});
export type AcceptOffers = z.infer<typeof acceptOffersSchema>;

interface Wanted {
  productId: number;
  varietyId: number | null;
  unitId: number;
  unitGrams: number | null;
  neededFrom: string;
  neededBy: string;
}
interface Harvested {
  productId: number;
  varietyId: number | null;
  unitId: number;
  harvestFrom: string;
  lastPickupDate: string;
}
/** Whether a harvest is what a request asks for, on days that suit. */
export const answersRequest = (listing: Harvested, request: Wanted): boolean =>
  listing.productId === request.productId &&
  (request.varietyId === null || listing.varietyId === request.varietyId) &&
  (request.unitGrams !== null || listing.unitId === request.unitId) &&
  listing.harvestFrom <= request.neededBy &&
  listing.lastPickupDate >= request.neededFrom;

/** How much of a request a quantity in another unit covers. In the unit of the request, and not rounded. */
export const inUnitOf = (request: Pick<Wanted, 'unitGrams'>, quantity: number, unitGrams: number): number =>
  request.unitGrams === null ? quantity : (quantity * unitGrams) / request.unitGrams;

/** The most that one unit of a harvest may cost, for a request with a highest price. */
export const highestPrice = (request: { unitGrams: number | null; maxPricePerUnitCents: number | null }, unitGrams: number): number | null =>
  request.maxPricePerUnitCents === null ? null : Math.floor(inUnitOf(request, request.maxPricePerUnitCents, unitGrams));
