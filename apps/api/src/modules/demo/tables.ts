import { pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { time } from '../../lib/columns.ts';

/** Everyone that a visitor plays with. */
export const demoPeople = pgTable('demo_people', {
  userId: uuid('user_id').primaryKey(),
  castId: uuid('cast_id').notNull(),
  part: text({ enum: ['farmer', 'buyer', 'support', 'neighbour', 'other_neighbour'] }).notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
});
export type Part = typeof demoPeople.$inferSelect.part;
