import { PAYMENT_STATUSES } from '@mavuno/shared';
import { sql } from 'drizzle-orm';
import { bigint, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { time } from '../../lib/columns.ts';

/** The same in all three, so that one piece of code can deal with M-Pesa for all of them. */
const transfer = {
  id: uuid().primaryKey().default(sql`uuidv7()`),
  ourReference: text('our_reference').notNull(),
  providerReference: text('provider_reference'),
  mpesaReceipt: text('mpesa_receipt'),
  phone: text().notNull(),
  amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
  checkAt: time('check_at').notNull().default(sql`now()`),
  checks: integer().notNull().default(0),
  createdAt: time('created_at').notNull().default(sql`now()`),
};

export const payments = pgTable('payments', {
  ...transfer,
  orderId: uuid('order_id').notNull(),
  status: text({ enum: PAYMENT_STATUSES }).notNull().default('created'),
});
export type PaymentRow = typeof payments.$inferSelect;

export const payouts = pgTable('payouts', {
  ...transfer,
  lotId: uuid('lot_id').notNull(),
  farmerId: uuid('farmer_id').notNull(),
  status: text({ enum: ['queued', 'pending', 'succeeded', 'failed'] }).notNull().default('queued'),
});
export type PayoutRow = typeof payouts.$inferSelect;

export const REFUND_REASONS = ['farmer_cancelled', 'buyer_cancelled', 'smaller_harvest', 'dispute', 'late_payment'] as const;
export const refunds = pgTable('refunds', {
  ...transfer,
  paymentId: uuid('payment_id').notNull(),
  lotId: uuid('lot_id'),
  reason: text({ enum: REFUND_REASONS }).notNull(),
  requestedBy: uuid('requested_by'),
  approvedBy: uuid('approved_by'),
  retryOf: uuid('retry_of'),
  status: text({ enum: ['waiting_for_approval', 'queued', 'pending', 'succeeded', 'failed'] }).notNull().default('queued'),
});
export type RefundRow = typeof refunds.$inferSelect;
