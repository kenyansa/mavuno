import { LOT_STATUSES } from '@mavuno/shared';
import { sql } from 'drizzle-orm';
import { bigint, integer, pgTable, smallint, text, uuid } from 'drizzle-orm/pg-core';
import { bytea, time } from '../../lib/columns.ts';

const cents = (name: string) => bigint(name, { mode: 'number' }).notNull();

export const orders = pgTable('orders', {
  id: uuid().primaryKey().default(sql`uuidv7()`),
  reference: text().notNull(),
  buyerId: uuid('buyer_id').notNull(),
  requestId: uuid('request_id'),
  feeRateBps: integer('fee_rate_bps').notNull(),
  feeMinimumCents: cents('fee_minimum_cents'),
  depositRateBps: integer('deposit_rate_bps').notNull(),
  paymentDueAt: time('payment_due_at'),
  createdAt: time('created_at').notNull().default(sql`now()`),
});
export type OrderRow = typeof orders.$inferSelect;

export const lots = pgTable('lots', {
  id: uuid().primaryKey().default(sql`uuidv7()`),
  orderId: uuid('order_id').notNull(),
  buyerId: uuid('buyer_id').notNull(),
  listingId: uuid('listing_id').notNull(),
  farmerId: uuid('farmer_id').notNull(),
  offerId: uuid('offer_id'),
  quantity: integer().notNull(),
  unitGrams: integer('unit_grams').notNull(),
  pricePerUnitCents: cents('price_per_unit_cents'),
  depositCents: cents('deposit_cents'),
  feeCents: cents('fee_cents'),
  pickupAt: time('pickup_at').notNull(),
  respondBy: time('respond_by').notNull(),
  acceptedAt: time('accepted_at'),
  handoverCodeHash: bytea('handover_code_hash'),
  handoverAttempts: smallint('handover_attempts').notNull().default(0),
  quantityCollected: integer('quantity_collected'),
  pickupAskedAt: time('pickup_asked_at'),
  disputedAt: time('disputed_at'),
  status: text({ enum: LOT_STATUSES }).notNull().default('offered'),
  endedAt: time('ended_at'),
  brokenBy: text('broken_by', { enum: ['buyer', 'farmer', 'both'] }),
});
export type LotRow = typeof lots.$inferSelect;
export type BrokenBy = LotRow['brokenBy'];
