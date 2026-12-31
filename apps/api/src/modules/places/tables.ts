import { pgTable, smallint, text } from 'drizzle-orm/pg-core';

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
