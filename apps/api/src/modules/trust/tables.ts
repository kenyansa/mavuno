import { sql } from 'drizzle-orm';
import { doublePrecision, integer, pgTable, pgView, smallint, text, uuid } from 'drizzle-orm/pg-core';
import { time } from '../../lib/columns.ts';

export const ratings = pgTable('ratings', {
  id: uuid().primaryKey().default(sql`uuidv7()`),
  lotId: uuid('lot_id').notNull(),
  buyerId: uuid('buyer_id').notNull(),
  farmerId: uuid('farmer_id').notNull(),
  raterId: uuid('rater_id').notNull(),
  ratedId: uuid('rated_id').notNull(),
  score: smallint().notNull(),
  comment: text(),
});

/** Only the ratings that may be shown already. Read these, and never the table, for what someone will see. */
export const shownRatings = pgView('shown_ratings', {
  id: uuid().notNull(),
  lotId: uuid('lot_id').notNull(),
  ratedId: uuid('rated_id').notNull(),
  score: smallint().notNull(),
  comment: text(),
  createdAt: time('created_at').notNull(),
}).existing();

export const userRecords = pgView('user_records', {
  userId: uuid('user_id').notNull(),
  kept: integer().notNull(),
  broken: integer().notNull(),
  ratings: integer().notNull(),
  average: doublePrecision(),
}).existing();
