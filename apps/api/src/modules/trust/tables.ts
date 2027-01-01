import { CONSEQUENCES, FLAG_KINDS, HANDLED, REPORT_KINDS, RULES, SEVERITIES, TRUST_LEVELS } from '@mavuno/shared';
import { sql } from 'drizzle-orm';
import { doublePrecision, integer, pgTable, pgView, smallint, text, uuid } from 'drizzle-orm/pg-core';
import { bytea, time } from '../../lib/columns.ts';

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

export const strikes = pgTable('strikes', {
  id: uuid().primaryKey().default(sql`uuidv7()`),
  userId: uuid('user_id').notNull(),
  severity: text({ enum: SEVERITIES }).notNull(),
  rule: text({ enum: RULES }).notNull(),
  reason: text().notNull(),
  lotId: uuid('lot_id'),
  givenBy: uuid('given_by').notNull(),
  consequence: text({ enum: CONSEQUENCES }).notNull(),
  until: time('until'),
  reviewedBy: uuid('reviewed_by'),
  expiresAt: time('expires_at').notNull(),
  removedAt: time('removed_at'),
  createdAt: time('created_at').notNull().default(sql`now()`),
});
export type StrikeRow = typeof strikes.$inferSelect;

export const strikeAppeals = pgTable('strike_appeals', {
  strikeId: uuid('strike_id').primaryKey(),
  givenBy: uuid('given_by').notNull(),
  reason: text().notNull(),
  outcome: text({ enum: ['upheld', 'removed'] }),
  answer: text(),
  decidedBy: uuid('decided_by'),
  decidedAt: time('decided_at'),
  createdAt: time('created_at').notNull().default(sql`now()`),
});
export type AppealRow = typeof strikeAppeals.$inferSelect;

export const flags = pgTable('flags', {
  id: uuid().primaryKey().default(sql`uuidv7()`),
  kind: text({ enum: FLAG_KINDS }).notNull(),
  userId: uuid('user_id').notNull(),
  otherUserId: uuid('other_user_id'),
  times: integer().notNull(),
  status: text({ enum: ['open', ...HANDLED] }).notNull().default('open'),
  handledBy: uuid('handled_by'),
  createdAt: time('created_at').notNull().default(sql`now()`),
});
export type FlagRow = typeof flags.$inferSelect;

export const reports = pgTable('reports', {
  id: uuid().primaryKey().default(sql`uuidv7()`),
  reporterId: uuid('reporter_id').notNull(),
  reportedId: uuid('reported_id').notNull(),
  lotId: uuid('lot_id'),
  listingId: uuid('listing_id'),
  kind: text({ enum: REPORT_KINDS }).notNull(),
  text: text().notNull(),
  status: text({ enum: ['open', ...HANDLED] }).notNull().default('open'),
  handledBy: uuid('handled_by'),
  createdAt: time('created_at').notNull().default(sql`now()`),
});
export type ReportRow = typeof reports.$inferSelect;

export const identityChecks = pgTable('identity_checks', {
  id: uuid().primaryKey().default(sql`uuidv7()`),
  userId: uuid('user_id').notNull(),
  idNumberEncrypted: bytea('id_number_encrypted'),
  idNumberHash: bytea('id_number_hash'),
  status: text({ enum: ['pending', 'passed', 'failed'] }).notNull().default('pending'),
  checkedBy: uuid('checked_by'),
  checkedAt: time('checked_at'),
  erasedAt: time('erased_at'),
  createdAt: time('created_at').notNull().default(sql`now()`),
});

/** What level everyone should have. The rules are in the migration that made this view. */
export const earnedTrust = pgView('earned_trust', {
  userId: uuid('user_id').notNull(),
  level: text({ enum: TRUST_LEVELS }).notNull(),
}).existing();
