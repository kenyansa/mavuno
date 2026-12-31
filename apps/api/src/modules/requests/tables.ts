import { OFFER_STATUSES, REQUEST_STATUSES } from '@mavuno/shared';
import { sql } from 'drizzle-orm';
import { bigint, date, doublePrecision, integer, pgTable, pgView, smallint, text, uuid } from 'drizzle-orm/pg-core';

export const requests = pgTable('requests', {
  id: uuid().primaryKey().default(sql`uuidv7()`),
  buyerId: uuid('buyer_id').notNull(),
  productId: integer('product_id').notNull(),
  varietyId: integer('variety_id'),
  unitId: integer('unit_id').notNull(),
  quantity: integer().notNull(),
  wardId: smallint('ward_id').notNull(),
  neededFrom: date('needed_from').notNull(),
  neededBy: date('needed_by').notNull(),
  maxPricePerUnitCents: bigint('max_price_per_unit_cents', { mode: 'number' }),
  notes: text(),
  status: text({ enum: REQUEST_STATUSES }).notNull().default('open'),
});
export type RequestRow = typeof requests.$inferSelect;

export const offers = pgTable('offers', {
  id: uuid().primaryKey().default(sql`uuidv7()`),
  requestId: uuid('request_id').notNull(),
  listingId: uuid('listing_id').notNull(),
  farmerId: uuid('farmer_id').notNull(),
  quantity: integer().notNull(),
  pricePerUnitCents: bigint('price_per_unit_cents', { mode: 'number' }).notNull(),
  status: text({ enum: OFFER_STATUSES }).notNull().default('pending'),
});
export type OfferRow = typeof offers.$inferSelect;

/** Which requests a farmer may answer. The rules are in the migration that made this view. */
export const nearFarmers = pgView('requests_near_farmers', {
  farmerId: uuid('farmer_id').notNull(),
  requestId: uuid('request_id').notNull(),
  metres: doublePrecision().notNull(),
}).existing();
