import { sql } from 'drizzle-orm';
import { pgTable, smallint, text, uuid } from 'drizzle-orm/pg-core';
import { time } from '../../lib/columns.ts';

// Keys, checks and indexes live in the migrations. These only describe columns to TypeScript, and a
// test compares them with the real tables.

export const counties = pgTable('counties', {
  id: smallint().primaryKey(),
  name: text().notNull(),
});

export const constituencies = pgTable('constituencies', {
  id: smallint().primaryKey(),
  countyId: smallint('county_id').notNull(),
  name: text().notNull(),
});

export const wards = pgTable('wards', {
  id: smallint().primaryKey(),
  constituencyId: smallint('constituency_id').notNull(),
  name: text().notNull(),
});

/** The pin is left out, so that it is never read by accident. Only farms.ts asks for it, by name. */
export const farms = pgTable('farms', {
  id: uuid().primaryKey().default(sql`uuidv7()`),
  ownerId: uuid('owner_id').notNull(),
  wardId: smallint('ward_id').notNull(),
  name: text(),
  verifiedAt: time('verified_at'),
  createdAt: time('created_at').notNull(),
});
