import { ROLES } from '@mavuno/shared';
import { inet, pgTable, smallint, text, uuid } from 'drizzle-orm/pg-core';
import { bytea, time } from '../../lib/columns.ts';

export const users = pgTable('users', {
  id: uuid().primaryKey(),
  name: text().notNull(),
  businessName: text('business_name'),
  phone: text(),
  wardId: smallint('ward_id').notNull(),
  language: text({ enum: ['sw', 'en'] }).notNull(),
  trustLevel: text('trust_level', { enum: ['new', 'verified', 'trusted'] }).notNull(),
  status: text({ enum: ['active', 'limited', 'suspended', 'banned', 'deleted'] }).notNull(),
  statusUntil: time('status_until'),
});

export const userRoles = pgTable('user_roles', {
  userId: uuid('user_id').notNull(),
  role: text({ enum: ROLES }).notNull(),
});

export const sessions = pgTable('sessions', {
  id: uuid().primaryKey(),
  userId: uuid('user_id').notNull(),
  tokenHash: bytea('token_hash').notNull(),
  expiresAt: time('expires_at').notNull(),
  revokedAt: time('revoked_at'),
});

export const signInCodes = pgTable('sign_in_codes', {
  id: uuid().primaryKey(),
  phone: text().notNull(),
  codeHash: bytea('code_hash').notNull(),
  ip: inet().notNull(),
  attempts: smallint().notNull(),
  expiresAt: time('expires_at').notNull(),
  usedAt: time('used_at'),
  createdAt: time('created_at').notNull(),
});

export const staffAuthenticators = pgTable('staff_authenticators', {
  userId: uuid('user_id').primaryKey(),
  secretEncrypted: bytea('secret_encrypted').notNull(),
  confirmedAt: time('confirmed_at'),
});
