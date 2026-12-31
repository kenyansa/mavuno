import { jsonb, pgTable, smallint, text, uuid } from 'drizzle-orm/pg-core';
import { bytea, time } from '../../lib/columns.ts';

export const messagesOut = pgTable('messages_out', {
  id: uuid().primaryKey(),
  userId: uuid('user_id'),
  phone: text(),
  eventKey: text('event_key').notNull(),
  template: text().notNull(),
  language: text({ enum: ['sw', 'en'] }).notNull(),
  params: jsonb().$type<Record<string, unknown>>().notNull(),
  secretParams: bytea('secret_params_encrypted'),
  status: text({ enum: ['queued', 'sending', 'sent', 'failed'] }).notNull(),
  providerReference: text('provider_reference'),
  attempts: smallint().notNull(),
  nextAttemptAt: time('next_attempt_at').notNull(),
  expiresAt: time('expires_at'),
  createdAt: time('created_at').notNull(),
});
