import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { brokenConstraint, Refusal } from '../../lib/errors.ts';
import { audit } from '../audit/index.ts';
import { record } from './ledger.ts';
import { newReference } from './reference.ts';
import { payments, payouts, refunds, type RefundRow } from './tables.ts';

interface Receiver {
  farmerId: string;
  phone: string;
  /** Payouts wait after a change of number, in case it was not the farmer who changed it. */
  pausedUntil: Date | null;
}

async function queuePayout(tx: Db, actorId: string | null, lotId: string, amountCents: number, to: Receiver): Promise<void> {
  const { pausedUntil, ...values } = to;
  const [added] = await tx
    .insert(payouts)
    .values({
      ...values, lotId, amountCents, ourReference: newReference('payout'),
      ...(pausedUntil && pausedUntil > new Date() ? { checkAt: pausedUntil } : {}),
    })
    .returning({ id: payouts.id });
  await audit(tx, { actorId, action: 'payout.queued', entityType: 'payout', entityId: added?.id ?? '', toStatus: 'queued' });
}

/** The deposit belongs to the farmer now. Queues it to be sent. */
export async function payFarmer(tx: Db, lot: { id: string; depositCents: number }, to: Receiver): Promise<void> {
  await record(tx, {
    eventKey: `lot:${lot.id}:deposit_released`,
    description: 'Deposit released to the farmer',
    cause: null,
    lines: [
      { account: 'deposits_held', amountCents: lot.depositCents, lotId: lot.id },
      { account: 'owed_to_farmers', amountCents: -lot.depositCents, lotId: lot.id },
    ],
  });
  await queuePayout(tx, null, lot.id, lot.depositCents, to);
}

/** The payment that booked an order. One that came too late, and went back whole, does not count. */
async function lockBookingPayment(tx: Db, orderId: string) {
  const [payment] = await tx
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.orderId, orderId),
        eq(payments.status, 'succeeded'),
        sql`NOT EXISTS (SELECT 1 FROM refunds WHERE refunds.payment_id = ${payments.id} AND refunds.reason = 'late_payment')`,
      ),
    )
    .for('update');
  if (!payment) throw new Error('A booked lot without its payment');
  return payment;
}

interface Return {
  orderId: string;
  lotId: string;
  depositCents: number;
  feeCents: number;
  reason: Exclude<RefundRow['reason'], 'late_payment'>;
  /** When staff decided it, and who was the second person for a large one (rule S4). */
  requestedBy?: string;
  approvedBy?: string | null;
}
/** Gives a buyer back the deposit of one lot, the fee, or a part of them. */
export async function payBack(tx: Db, { orderId, lotId, depositCents, feeCents, reason, requestedBy, approvedBy }: Return): Promise<void> {
  const amountCents = depositCents + feeCents;
  if (amountCents === 0) return;
  const payment = await lockBookingPayment(tx, orderId);
  const { rows } = await tx.execute<{ cents: string }>(
    sql`SELECT coalesce(sum(amount_cents), 0) AS cents FROM refunds WHERE payment_id = ${payment.id} AND status <> 'failed'`,
  );
  // Whatever went wrong elsewhere, nobody gets back more than they paid.
  if (Number(rows[0]?.cents) + amountCents > payment.amountCents) throw new Error('More to pay back than was paid');
  const [refund] = await tx
    .insert(refunds)
    .values({ paymentId: payment.id, lotId, reason, requestedBy, approvedBy, phone: payment.phone, amountCents, ourReference: newReference('refund') })
    .returning({ id: refunds.id });
  const refundId = refund?.id ?? '';
  await record(tx, {
    eventKey: `refund:${refundId}:owed`,
    description: `To be paid back: ${reason}`,
    cause: { refundId },
    lines: [
      { account: 'deposits_held', amountCents: depositCents, lotId },
      { account: 'fee_income', amountCents: feeCents, lotId },
      { account: 'owed_to_buyers', amountCents: -amountCents, lotId },
    ],
  });
  await audit(tx, { actorId: requestedBy ?? null, action: 'refund.queued', entityType: 'refund', entityId: refundId, toStatus: 'queued', reason });
}

/** Tries a failed payout again. The money is still owed, so the ledger does not change until it arrives. */
export async function retryPayout(db: Db, staffId: string, id: string, receiverOf: (tx: Db, farmerId: string) => Promise<Receiver>): Promise<void> {
  await db
    .transaction(async (tx) => {
      const [failed] = await tx.select().from(payouts).where(and(eq(payouts.id, id), eq(payouts.status, 'failed')));
      if (!failed) throw new Refusal(404, 'not_found');
      await queuePayout(tx, staffId, failed.lotId, failed.amountCents, await receiverOf(tx, failed.farmerId));
    })
    .catch((error: unknown) => {
      if (brokenConstraint(error) === 'payouts_one_for_each_lot') throw new Refusal(409, 'already_decided');
      throw error;
    });
}

export async function retryRefund(db: Db, staffId: string, id: string): Promise<void> {
  await db
    .transaction(async (tx) => {
      const [failed] = await tx.select().from(refunds).where(and(eq(refunds.id, id), eq(refunds.status, 'failed')));
      if (!failed) throw new Refusal(404, 'not_found');
      const { paymentId, lotId, reason, phone, amountCents } = failed;
      const [added] = await tx
        .insert(refunds)
        .values({ paymentId, lotId, reason, phone, amountCents, retryOf: id, ourReference: newReference('refund') })
        .returning({ id: refunds.id });
      await audit(tx, { actorId: staffId, action: 'refund.queued', entityType: 'refund', entityId: added?.id ?? '', toStatus: 'queued', reason });
    })
    .catch((error: unknown) => {
      if (brokenConstraint(error) === 'refunds_retry_of_key') throw new Refusal(409, 'already_decided');
      throw error;
    });
}
