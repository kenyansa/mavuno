import type { Answers } from '@mavuno/shared';
import { bigint, boolean, date, integer, jsonb, pgView, smallint, text, uuid } from 'drizzle-orm/pg-core';

/** What buyers may find. The rules are in the migration that made this view. It has no pins. */
export const searchable = pgView('searchable_listings', {
  id: uuid().notNull(),
  farmerId: uuid('farmer_id').notNull(),
  productId: integer('product_id').notNull(),
  varietyId: integer('variety_id'),
  varietyNote: text('variety_note'),
  unitId: integer('unit_id').notNull(),
  unitGrams: integer('unit_grams').notNull(),
  pricePerUnitCents: bigint('price_per_unit_cents', { mode: 'number' }).notNull(),
  quantityFree: integer('quantity_free').notNull(),
  harvestFrom: date('harvest_from').notNull(),
  harvestTo: date('harvest_to').notNull(),
  lastPickupDate: date('last_pickup_date').notNull(),
  harvestConfirmed: boolean('harvest_confirmed').notNull(),
  answers: jsonb().$type<Answers>().notNull(),
  notes: text(),
  wardId: smallint('ward_id').notNull(),
  farmVerified: boolean('farm_verified').notNull(),
  trustLevel: text('trust_level', { enum: ['new', 'verified', 'trusted'] }).notNull(),
}).existing();
