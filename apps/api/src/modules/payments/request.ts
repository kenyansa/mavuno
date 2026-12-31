import type { PaymentStatus } from '@mavuno/shared';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { audit } from '../audit/index.ts';
import { record } from './ledger.ts';
import { newReference } from './reference.ts';
import { payments, payouts, refunds, type PaymentRow } from './tables.ts';

const OPEN = ['created', 'pending'] as const;

/** Whether the buyer's phone may still be asking for the PIN, or we do not yet know how it ended. */
export async function hasOpenPayment(tx: Db, orderId: string): Promise<boolean> {
  return (await tx.$count(payments, and(eq(payments.orderId, orderId), inArray(payments.status, [...OPEN])))) > 0;
}

/** Queues a prompt on the buyer's phone. The worker sends it once this transaction is saved. */
export async function requestPayment(tx: Db, payment: { orderId: string; buyerId: string; phone: string; amountCents: number }): Promise<void> {
  const { buyerId, ...values } = payment;
  const [added] = await tx.insert(payments).values({ ...values, ourReference: newReference('payment') }).returning({ id: payments.id });
  await audit(tx, { actorId: buyerId, action: 'payment.asked', entityType: 'payment', entityId: added?.id ?? '', toStatus: 'created' });
}

/** How the newest payment of each order went. */
export async function latestPayments(db: Db, orderIds: string[]): Promise<Map<string, PaymentStatus>> {
  const rows = await db
    .selectDistinctOn([payments.orderId], { orderId: payments.orderId, status: payments.status })
    .from(payments)
    .where(inArray(payments.orderId, orderIds))
    .orderBy(payments.orderId, desc(payments.id));
  return new Map(rows.map((row) => [row.orderId, row.status]));
}

interface PaidLot {
  id: string;
  depositCents: number;
  feeCents: number;
}
/** Records a payment that books its lots. */
export async function recordBooking(tx: Db, payment: PaymentRow, lots: PaidLot[]): Promise<void> {
  await record(tx, {
    eventKey: `payment:${payment.id}:succeeded`,
    description: 'Deposit and booking fee received',
    cause: { paymentId: payment.id },
    lines: [
      { account: 'mpesa', amountCents: payment.amountCents },
      ...lots.flatMap((lot) => [
        { account: 'deposits_held' as const, amountCents: -lot.depositCents, lotId: lot.id },
        { account: 'fee_income' as const, amountCents: -lot.feeCents, lotId: lot.id },
      ]),
    ],
  });
}

/** Records a payment that has nothing left to pay for, and queues all of it to go back. */
export async function returnPayment(tx: Db, payment: PaymentRow): Promise<void> {
  await record(tx, {
    eventKey: `payment:${payment.id}:succeeded`,
    description: 'Payment received too late, to be sent back',
    cause: { paymentId: payment.id },
    lines: [
      { account: 'mpesa', amountCents: payment.amountCents },
      { account: 'owed_to_buyers', amountCents: -payment.amountCents },
    ],
  });
  const [added] = await tx
    .insert(refunds)
    .values({
      paymentId: payment.id, reason: 'late_payment', phone: payment.phone, amountCents: payment.amountCents, ourReference: newReference('refund'),
    })
    .returning({ id: refunds.id });
  await audit(tx, { actorId: null, action: 'refund.queued', entityType: 'refund', entityId: added?.id ?? '', toStatus: 'queued', reason: 'late_payment' });
}

/**
 * M-Pesa says that something has happened. Anyone could send that, so it only makes us ask M-Pesa sooner.
 * This is also why the same message twice, or much too late, changes nothing.
 */
export async function lookSooner(db: Db, reference: string): Promise<void> {
  for (const table of [payments, payouts, refunds]) {
    await db
      .update(table)
      .set({ checkAt: sql`now()` })
      .where(and(or(eq(table.ourReference, reference), eq(table.providerReference, reference)), eq(table.status, 'pending')));
  }
}
