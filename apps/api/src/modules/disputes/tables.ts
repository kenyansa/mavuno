import { DISPUTE_STATUSES, OUTCOMES, PROBLEMS } from '@mavuno/shared';
import { sql } from 'drizzle-orm';
import { bigint, boolean, pgTable, smallint, text, uuid } from 'drizzle-orm/pg-core';
import { time } from '../../lib/columns.ts';

const id = () => uuid().primaryKey().default(sql`uuidv7()`);
const createdAt = () => time('created_at').notNull().default(sql`now()`);

export const disputes = pgTable('disputes', {
  id: id(),
  lotId: uuid('lot_id').notNull(),
  buyerId: uuid('buyer_id').notNull(),
  farmerId: uuid('farmer_id').notNull(),
  openedBy: uuid('opened_by'),
  kind: text({ enum: PROBLEMS }).notNull(),
  reason: text(),
  answer: text(),
  answeredAt: time('answered_at'),
  answerDueAt: time('answer_due_at'),
  decisionDueAt: time('decision_due_at'),
  status: text({ enum: DISPUTE_STATUSES }).notNull(),
  appealUntil: time('appeal_until'),
  buyerAcceptedAt: time('buyer_accepted_at'),
  farmerAcceptedAt: time('farmer_accepted_at'),
  closedAt: time('closed_at'),
  createdAt: createdAt(),
});
export type DisputeRow = typeof disputes.$inferSelect;

export const disputePhotos = pgTable('dispute_photos', {
  id: id(),
  disputeId: uuid('dispute_id').notNull(),
  submittedBy: uuid('submitted_by').notNull(),
  storageKey: text('storage_key').notNull(),
});

export const decisions = pgTable('dispute_decisions', {
  id: id(),
  disputeId: uuid('dispute_id').notNull(),
  round: smallint().notNull(),
  outcome: text({ enum: OUTCOMES }).notNull(),
  farmerShareCents: bigint('farmer_share_cents', { mode: 'number' }).notNull(),
  reason: text().notNull(),
  decidedBy: uuid('decided_by').notNull(),
  needsCheck: boolean('needs_check').notNull(),
  checkedBy: uuid('checked_by'),
  checkResult: text('check_result', { enum: ['approved', 'sent_back'] }),
  createdAt: createdAt(),
});
export type DecisionRow = typeof decisions.$inferSelect;

export const appeals = pgTable('appeals', {
  id: id(),
  disputeId: uuid('dispute_id').notNull(),
  appellantId: uuid('appellant_id').notNull(),
  reason: text().notNull(),
  createdAt: createdAt(),
});
