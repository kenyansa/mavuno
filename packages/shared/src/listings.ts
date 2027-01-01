import { z } from 'zod';
import type { Question } from './catalogue.ts';
import { optionalPublicText } from './contacts.ts';
import { daySchema } from './dates.ts';

export const LISTING_STATUSES = ['draft', 'active', 'closed', 'expired', 'withdrawn', 'suspended'] as const;

/** Also a rule in the database. */
export const MAX_PHOTOS = 5;

export const MAX_QUANTITY = 1_000_000;
const quantity = z.number().int().min(1).max(MAX_QUANTITY);
const id = z.number().int().min(1).max(2_147_483_647);

export const answersSchema = z.record(z.string(), z.union([z.string().max(100), z.number()]));
export type Answers = z.infer<typeof answersSchema>;

export const listingDates = { harvestFrom: daySchema, harvestTo: daySchema, lastPickupDate: daySchema };
/** The order of the dates. Whether they are too old or too far away depends on the day and the settings. */
function checkDates(value: { harvestFrom: string; harvestTo: string; lastPickupDate: string }, context: z.RefinementCtx): void {
  if (value.harvestTo < value.harvestFrom) context.addIssue({ code: 'custom', path: ['harvestTo'] });
  if (value.lastPickupDate < value.harvestFrom) context.addIssue({ code: 'custom', path: ['lastPickupDate'] });
}

export const saveListingSchema = z
  .object({
    farmId: z.uuid(),
    productId: id,
    varietyId: id.nullable(),
    varietyNote: optionalPublicText(60),
    unitId: id,
    /** Only for units whose weight differs from farm to farm. */
    unitGrams: z.number().int().min(1).max(1_000_000).nullable(),
    pricePerUnitCents: z.number().int().min(1).max(1_000_000_000),
    quantity,
    ...listingDates,
    answers: answersSchema,
    notes: optionalPublicText(300),
  })
  .superRefine(checkDates);
export type SaveListing = z.output<typeof saveListingSchema>;

/** F1 and F7: the produce is the farmer's to sell, and safe. */
export const publishSchema = z.object({ declared: z.literal(true) });

export const confirmHarvestSchema = z.object({ quantity, ...listingDates }).superRefine(checkDates);
export type ConfirmHarvest = z.output<typeof confirmHarvestSchema>;

export const namesSchema = z.object({ nameEn: z.string(), nameSw: z.string() });

/** A listing as its own farmer sees it. */
export const myListingSchema = z.object({
  id: z.uuid(),
  status: z.enum(LISTING_STATUSES),
  farmId: z.uuid(),
  /** Sent along, because a product that has closed is not on the public list. */
  names: z.object({ product: namesSchema, variety: namesSchema.nullable(), unit: namesSchema }),
  productId: z.number().int(),
  varietyId: z.number().int().nullable(),
  varietyNote: z.string().nullable(),
  unitId: z.number().int(),
  unitGrams: z.number().int(),
  pricePerUnitCents: z.number().int(),
  quantityEstimated: z.number().int(),
  quantityBookable: z.number().int(),
  quantityHeld: z.number().int(),
  quantityBooked: z.number().int(),
  ...listingDates,
  harvestConfirmed: z.boolean(),
  /** Somebody reported that it is not safe, and staff are looking at it. */
  isHidden: z.boolean(),
  /** The first day on which the harvest can be confirmed. */
  confirmFrom: daySchema,
  answers: answersSchema,
  notes: z.string().nullable(),
  /** In the order they are shown. */
  photoIds: z.array(z.uuid()),
});
export type MyListing = z.infer<typeof myListingSchema>;

/** After the first day of harvest, buyers no longer see a listing that its farmer has not confirmed. */
export const isWaitingToBeConfirmed = (listing: Pick<MyListing, 'harvestConfirmed' | 'harvestFrom'>, today: string): boolean =>
  !listing.harvestConfirmed && listing.harvestFrom < today;

/** Which answers are missing, wrong, or belong to no question. */
export function wrongAnswers(questions: readonly Question[], answers: Answers): string[] {
  const known = new Set(questions.map((question) => question.key));
  const extra = Object.keys(answers).filter((key) => !known.has(key));
  const wrong = questions.filter((question) => {
    const answer = answers[question.key];
    if (answer === undefined) return question.required;
    switch (question.type) {
      case 'choice':
        return !question.options.some((option) => option.value === answer);
      case 'number':
        return typeof answer !== 'number' || answer < question.min || answer > question.max;
      case 'date':
        return !daySchema.safeParse(answer).success;
    }
  });
  return [...wrong.map((question) => question.key), ...extra];
}

/** How much may be booked. Early estimates are often too high, so a part is kept back until harvest. */
export const bookableQuantity = (estimated: number, confirmed: boolean, unconfirmedPercent: number): number =>
  confirmed ? estimated : Math.floor((estimated * unconfirmedPercent) / 100);
