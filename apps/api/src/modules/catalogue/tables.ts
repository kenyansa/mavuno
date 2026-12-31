import { PRODUCT_STATUSES, SUGGESTION_STATUSES, type Question } from '@mavuno/shared';
import { sql } from 'drizzle-orm';
import { boolean, integer, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { time } from '../../lib/columns.ts';

export const products = pgTable('products', {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  slug: text().notNull(),
  nameEn: text('name_en').notNull(),
  nameSw: text('name_sw').notNull(),
  menuGroup: text('menu_group'),
  status: text({ enum: PRODUCT_STATUSES }).notNull(),
  maxDistanceKm: integer('max_distance_km'),
  questions: jsonb().$type<Question[]>().notNull().default([]),
});

export const varieties = pgTable('varieties', {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  productId: integer('product_id').notNull(),
  nameEn: text('name_en').notNull(),
  nameSw: text('name_sw').notNull(),
  needsNote: boolean('needs_note').notNull(),
});

export const units = pgTable('units', {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  productId: integer('product_id').notNull(),
  code: text().notNull(),
  nameEn: text('name_en').notNull(),
  nameSw: text('name_sw').notNull(),
  grams: integer(),
});

export const productInterest = pgTable('product_interest', {
  userId: uuid('user_id').notNull(),
  productId: integer('product_id').notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
});

export const productSuggestions = pgTable('product_suggestions', {
  id: uuid().primaryKey().default(sql`uuidv7()`),
  userId: uuid('user_id').notNull(),
  name: text().notNull(),
  notes: text(),
  status: text({ enum: SUGGESTION_STATUSES }).notNull().default('pending'),
  productId: integer('product_id'),
  decidedBy: uuid('decided_by'),
  decisionReason: text('decision_reason'),
  createdAt: time('created_at').notNull().defaultNow(),
});
