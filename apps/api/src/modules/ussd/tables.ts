import { sql } from 'drizzle-orm';
import { integer, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { time } from '../../lib/columns.ts';
import type { Answers } from './screens.ts';

export const ussdSessions = pgTable('ussd_sessions', {
  id: uuid().primaryKey().default(sql`uuidv7()`),
  providerSessionId: text('provider_session_id').notNull(),
  phone: text().notNull(),
  userId: uuid('user_id'),
  step: text().notNull(),
  answers: jsonb().$type<Answers>().notNull().default({}),
  inputs: integer().notNull().default(0),
  screen: text().notNull().default(''),
  expiresAt: time('expires_at').notNull(),
  endedAt: time('ended_at'),
  createdAt: time('created_at').notNull().default(sql`now()`),
});
export type SessionRow = typeof ussdSessions.$inferSelect;
