import { z } from 'zod';
import { daySchema } from './dates.ts';
import { MAX_QUANTITY, namesSchema } from './listings.ts';
import type { Cents } from './money.ts';
import { pointSchema, wardIdSchema, wardPlaceSchema } from './places.ts';
import { recordSchema } from './trust.ts';

export const LOT_STATUSES = [
  'offered', 'accepted', 'booked', 'completed', 'declined', 'expired', 'cancelled',
  'cancelled_by_buyer', 'cancelled_by_farmer', 'disputed', 'refunded', 'split',
] as const;
export type LotStatus = (typeof LOT_STATUSES)[number];

export const PAYMENT_STATUSES = ['created', 'pending', 'succeeded', 'failed'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Where an order is as a whole. Worked out from its lots, so the two can never disagree. */
export const ORDER_STAGES = ['waiting', 'to_pay', 'booked', 'ended'] as const;
export type OrderStage = (typeof ORDER_STAGES)[number];

export function orderStage(statuses: readonly LotStatus[]): OrderStage {
  if (statuses.includes('offered')) return 'waiting';
  if (statuses.includes('accepted')) return 'to_pay';
  if (statuses.includes('booked') || statuses.includes('disputed')) return 'booked';
  return 'ended';
}

export interface Rates {
  feeRateBps: number;
  feeMinimumCents: Cents;
  depositRateBps: number;
}
interface Priced {
  quantity: number;
  pricePerUnitCents: Cents;
}

export const valueOf = ({ quantity, pricePerUnitCents }: Priced): Cents => quantity * pricePerUnitCents;

/** A part of an amount, in hundredths of a percent. In whole shillings, because M-Pesa moves nothing smaller. */
const partOf = (cents: Cents, bps: number): Cents => Math.round((cents * bps) / 1_000_000) * 100;

/**
 * The deposit and the booking fee of each lot. The fee has a minimum for the whole order, so it is
 * worked out once and then shared by value, and the shares always add up to it.
 */
export function withCharges<Lot extends Priced>(lots: readonly Lot[], rates: Rates): (Lot & { depositCents: Cents; feeCents: Cents })[] {
  const total = lots.reduce((sum, lot) => sum + valueOf(lot), 0);
  const fee = Math.max(rates.feeMinimumCents, partOf(total, rates.feeRateBps));
  let shared = 0;
  let before = 0;
  return lots.map((lot) => {
    const value = valueOf(lot);
    shared += value;
    // Rounds the running total, not each share, so no shilling is lost or made.
    const until = Math.round((fee * (shared / total)) / 100) * 100;
    const feeCents = until - before;
    before = until;
    return { ...lot, depositCents: Math.max(100, partOf(value, rates.depositRateBps)), feeCents };
  });
}

/** Pickups are on the hour, in daylight. */
export const PICKUP_HOURS = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18] as const;
export const pickupSchema = z.object({ day: daySchema, hour: z.number().int().min(6).max(18) });
export type Pickup = z.infer<typeof pickupSchema>;
/** Kenya has no summer time, so it is always three hours ahead. */
export const pickupTime = ({ day, hour }: Pickup): Date => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00+03:00`);

export const placeOrderSchema = z.object({
  /** Where the produce will go, for products that may not travel far. */
  wardId: wardIdSchema,
  pickup: pickupSchema,
  lots: z
    .array(
      z.object({
        listingId: z.uuid(),
        quantity: z.number().int().min(1).max(MAX_QUANTITY),
        /** The price that the buyer saw. If the farmer has changed it since, the buyer must look again. */
        pricePerUnitCents: z.number().int().min(1),
      }),
    )
    .min(1)
    .max(20)
    .refine((lots) => new Set(lots.map((lot) => lot.listingId)).size === lots.length),
});
export type PlaceOrder = z.output<typeof placeOrderSchema>;

/** What an order costs and how much time there is, to show before ordering. */
export const orderTermsSchema = z.object({
  feeRateBps: z.number().int(),
  feeMinimumCents: z.number().int(),
  depositRateBps: z.number().int(),
  answerHours: z.number().int(),
  paymentMinutes: z.number().int(),
});
export type OrderTerms = z.infer<typeof orderTermsSchema>;

export const answerLotSchema = z.object({ accept: z.boolean() });

const quantity = z.number().int().min(1).max(MAX_QUANTITY);
/** What the farmer enters at the farm: the buyer's code, and how much was collected. */
export const handoverSchema = z.object({ code: z.string().regex(/^\d{6}$/), quantity });
export type Handover = z.infer<typeof handoverSchema>;
export const reduceLotSchema = z.object({ quantity });
/** Some of these are nobody's fault, and bring no strike when they are reported early. */
export const FARMER_REASONS = ['drought', 'flood', 'pests', 'illness', 'roads', 'other'] as const;
export type FarmerReason = (typeof FARMER_REASONS)[number];
export const isHonest = (reason: FarmerReason): boolean => reason !== 'other';
export const farmerCancelSchema = z.object({ reason: z.enum(FARMER_REASONS) });
/** Whether the buyer was told that the deposit goes back. If that has changed since, they must look again. */
export const buyerCancelSchema = z.object({ refund: z.boolean() });

const cents = z.number().int();
const time = z.iso.datetime();

/** The other side of a lot, once the deposit is paid and until some time after the end. */
export const contactSchema = z.object({
  name: z.string(),
  businessName: z.string().nullable(),
  /** Empty once they have deleted their account. */
  phone: z.string().nullable(),
  /** Where the farm is, if the farmer has marked it. Only the buyer gets it. */
  pin: pointSchema.nullable(),
});
export type Contact = z.infer<typeof contactSchema>;

/** One farmer's part of an order, as both sides see it. */
export const lotSchema = z.object({
  id: z.uuid(),
  listingId: z.uuid(),
  status: z.enum(LOT_STATUSES),
  names: z.object({ product: namesSchema, variety: namesSchema.nullable(), unit: namesSchema }),
  varietyNote: z.string().nullable(),
  /** The ward of the farm. */
  place: wardPlaceSchema,
  quantity: z.number().int(),
  unitGrams: z.number().int(),
  pricePerUnitCents: cents,
  valueCents: cents,
  depositCents: cents,
  /** What the buyer pays the farmer at the farm. */
  balanceCents: cents,
  /** What was really collected. */
  quantityCollected: z.number().int().nullable(),
  pickupAt: time,
  /** Until then, both sides can change a booking without anyone losing the deposit. */
  freeUntil: time,
  respondBy: time,
  /** From then on, either side can report a problem with a booking. */
  reportFrom: time,
  /** Whether there is or was a dispute about it. */
  hasProblem: z.boolean(),
  /** How the other side has kept to what they agreed before. */
  record: recordSchema,
  /** Until when the reader can rate the other side. Empty when they cannot, or already have. */
  rateUntil: time.nullable(),
  contact: contactSchema.nullable(),
});
export type Lot = z.infer<typeof lotSchema>;

export const orderSchema = z.object({
  id: z.uuid(),
  reference: z.string(),
  createdAt: time,
  stage: z.enum(ORDER_STAGES),
  paymentDueAt: time.nullable(),
  /** The deposits and the fee of the lots that go on. */
  depositCents: cents,
  feeCents: cents,
  /** How the newest payment went. */
  payment: z.enum(PAYMENT_STATUSES).nullable(),
  /** The code is for the buyer alone, who gives it to the farmer after checking the produce. */
  lots: z.array(lotSchema.extend({ code: z.string().nullable() })),
});
export type Order = z.infer<typeof orderSchema>;

/** A lot as its farmer sees it. */
export const bookingSchema = lotSchema.extend({
  reference: z.string(),
  /** When the buyer must have paid, once the lot is accepted. */
  paymentDueAt: time.nullable(),
});
export type Booking = z.infer<typeof bookingSchema>;

/** A deposit that was sent to a farmer, or soon will be. */
export const payoutSchema = z.object({
  id: z.uuid(),
  reference: z.string(),
  amountCents: cents,
  arrived: z.boolean(),
  createdAt: time,
});
export type Payout = z.infer<typeof payoutSchema>;

const mpesaDifferenceSchema = z.object({
  /** Our own reference for the transfer. */
  reference: z.string(),
  problem: z.enum(['not_recorded', 'not_at_mpesa', 'not_the_same']),
});
export type MpesaDifference = z.infer<typeof mpesaDifferenceSchema>;

/** What staff should look at. There are no phone numbers in it. */
export const moneyAttentionSchema = z.object({
  /** M-Pesa said no. The money is still owed. */
  failed: z.array(
    z.object({ kind: z.enum(['payout', 'refund']), id: z.uuid(), reference: z.string(), amountCents: cents, createdAt: time }),
  ),
  slow: z.array(z.object({ kind: z.enum(['payment', 'payout', 'refund']), reference: z.string(), amountCents: cents })),
  /** Bookings whose code was entered wrong too often. */
  lockedLots: z.array(z.object({ id: z.uuid(), reference: z.string() })),
  checks: z.array(z.object({ day: daySchema, compared: z.number().int(), differences: z.array(mpesaDifferenceSchema) })),
  accounts: z.array(
    z.object({ account: z.enum(['mpesa', 'deposits_held', 'owed_to_farmers', 'owed_to_buyers', 'fee_income', 'mpesa_charges']), cents }),
  ),
});
export type MoneyAttention = z.infer<typeof moneyAttentionSchema>;
