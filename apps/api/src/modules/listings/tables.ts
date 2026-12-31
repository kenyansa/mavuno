import { LISTING_STATUSES, type Answers } from '@mavuno/shared';
import { sql } from 'drizzle-orm';
import { bigint, date, integer, jsonb, pgTable, smallint, text, uuid } from 'drizzle-orm/pg-core';
import { bytea, time } from '../../lib/columns.ts';

export const listings = pgTable('listings', {
  id: uuid().primaryKey().default(sql`uuidv7()`),
  farmerId: uuid('farmer_id').notNull(),
  farmId: uuid('farm_id').notNull(),
  productId: integer('product_id').notNull(),
  varietyId: integer('variety_id'),
  varietyNote: text('variety_note'),
  unitId: integer('unit_id').notNull(),
  unitGrams: integer('unit_grams').notNull(),
  pricePerUnitCents: bigint('price_per_unit_cents', { mode: 'number' }).notNull(),
  quantityEstimated: integer('quantity_estimated').notNull(),
  quantityBookable: integer('quantity_bookable').notNull(),
  quantityHeld: integer('quantity_held').notNull().default(0),
  quantityBooked: integer('quantity_booked').notNull().default(0),
  harvestFrom: date('harvest_from').notNull(),
  harvestTo: date('harvest_to').notNull(),
  lastPickupDate: date('last_pickup_date').notNull(),
  harvestConfirmedAt: time('harvest_confirmed_at'),
  answers: jsonb().$type<Answers>().notNull(),
  notes: text(),
  declaredAt: time('declared_at'),
  hiddenAt: time('hidden_at'),
  remindersSent: smallint('reminders_sent').notNull().default(0),
  remindedOn: date('reminded_on'),
  lateToldAt: time('late_told_at'),
  status: text({ enum: LISTING_STATUSES }).notNull().default('draft'),
});
export type ListingRow = typeof listings.$inferSelect;

export const listingPhotos = pgTable('listing_photos', {
  id: uuid().primaryKey().default(sql`uuidv7()`),
  listingId: uuid('listing_id').notNull(),
  position: smallint().notNull(),
  storageKey: text('storage_key').notNull(),
  contentHash: bytea('content_hash').notNull(),
});
