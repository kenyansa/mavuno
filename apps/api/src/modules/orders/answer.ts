import { withCharges } from '@mavuno/shared';
import { and, eq, isNotNull, lte, sql } from 'drizzle-orm';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { tell } from '../accounts/index.ts';
import { readSettings } from '../admin/index.ts';
import { holdStock, releaseHeld } from '../listings/index.ts';
import { hasOpenPayment } from '../payments/index.ts';
import { lockOrder, moveLot, ownLot, ownOrder } from './lots.ts';
import { lots, orders, type LotRow, type OrderRow } from './tables.ts';
import { soldIn } from './tell.ts';

/** The farmer says yes or no. A yes holds the quantity, so it can no longer be sold to anyone else. */
export async function answerLot(db: Db, keys: Keys, farmerId: string, id: string, accept: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    const { order, lot } = await ownLot(tx, farmerId, id);
    // The timer runs once a minute. An answer in between is late too.
    if (lot.status !== 'offered' || lot.respondBy <= new Date()) throw new Refusal(409, 'lot_changed');
    if (accept) {
      await acceptLot(tx, lot);
    } else {
      await moveLot(tx, lot, { actorId: farmerId, to: 'declined' });
    }
    await afterAnswers(tx, keys, order);
  });
}

/** Keeps the produce for this buyer. */
export async function acceptLot(tx: Db, lot: LotRow): Promise<void> {
  await holdStock(tx, lot.listingId, lot.quantity);
  await moveLot(tx, lot, { actorId: lot.farmerId, to: 'accepted', change: { acceptedAt: sql`now()` } });
}

/** Once the last farmer has answered: the buyer's time to pay begins, or the order is over. */
export async function afterAnswers(tx: Db, keys: Keys, order: OrderRow): Promise<void> {
  const all = await tx.select().from(lots).where(eq(lots.orderId, order.id));
  if (all.some((lot) => lot.status === 'offered')) return;
  const accepted = all.filter((lot) => lot.status === 'accepted');
  if (!accepted.length) return tell(tx, keys, order.buyerId, 'order_refused', order.id, { reference: order.reference }, null);

  // The smallest fee is for the whole order, so its shares change when a farmer drops out.
  let cents = 0;
  for (const { id, depositCents, feeCents } of withCharges(accepted, order)) {
    cents += depositCents + feeCents;
    await tx.update(lots).set({ depositCents, feeCents }).where(and(eq(lots.id, id), eq(lots.status, 'accepted')));
  }
  const { payment_minutes: minutes } = await readSettings(tx, 'payment_minutes');
  const dueAt = new Date(Math.min(Date.now() + minutes * 60_000, ...accepted.map((lot) => lot.pickupAt.getTime())));
  await tx.update(orders).set({ paymentDueAt: dueAt }).where(eq(orders.id, order.id));
  await tell(tx, keys, order.buyerId, 'order_to_pay', order.id, {
    reference: order.reference, farmers: accepted.length, asked: all.length, cents, dueAt: dueAt.toISOString(),
  }, null);
}

async function endHold(tx: Db, keys: Keys, order: OrderRow, lot: LotRow, actorId: string | null, to: 'cancelled' | 'expired') {
  await moveLot(tx, lot, { actorId, to });
  await releaseHeld(tx, lot.listingId, lot.quantity);
  await tell(tx, keys, lot.farmerId, 'hold_ended', lot.id, await soldIn(tx, order, lot), null);
}

/** Before paying, a buyer may stop at no cost, for example because too few farmers accepted. */
export async function cancelOrder(db: Db, keys: Keys, buyerId: string, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { order, lots: all } = await ownOrder(tx, buyerId, id);
    // The buyer may be typing the PIN right now.
    if (await hasOpenPayment(tx, id)) throw new Refusal(409, 'payment_open');
    const accepted = all.filter((lot) => lot.status === 'accepted');
    if (!accepted.length || all.some((lot) => lot.status === 'offered')) throw new Refusal(409, 'lot_changed');
    for (const lot of accepted) await endHold(tx, keys, order, lot, buyerId, 'cancelled');
  });
}

/** Ends the offers that no farmer answered in time. Gives how many orders changed. Safe to repeat. */
export async function expireOffers(db: Db, keys: Keys): Promise<number> {
  const due = await db
    .selectDistinct({ id: lots.orderId })
    .from(lots)
    .where(and(eq(lots.status, 'offered'), lte(lots.respondBy, sql`now()`)));
  for (const { id } of due) {
    await db.transaction(async (tx) => {
      const { order, lots: all } = await lockOrder(tx, id);
      const late = all.filter((lot) => lot.status === 'offered' && lot.respondBy <= new Date());
      for (const lot of late) await moveLot(tx, lot, { actorId: null, to: 'expired' });
      if (late.length) await afterAnswers(tx, keys, order);
    });
  }
  return due.length;
}

/** Ends the orders that were not paid in time, and frees what was held. Safe to repeat. */
export async function expireHolds(db: Db, keys: Keys): Promise<number> {
  const due = await db
    .selectDistinct({ id: orders.id })
    .from(orders)
    .innerJoin(lots, and(eq(lots.orderId, orders.id), eq(lots.status, 'accepted')))
    .where(and(isNotNull(orders.paymentDueAt), lte(orders.paymentDueAt, sql`now()`)));
  for (const { id } of due) {
    await db.transaction(async (tx) => {
      const { order, lots: all } = await lockOrder(tx, id);
      // A payment may have arrived while this waited for the lock.
      const held = all.filter((lot) => lot.status === 'accepted');
      for (const lot of held) await endHold(tx, keys, order, lot, null, 'expired');
      if (held.length) await tell(tx, keys, order.buyerId, 'order_not_paid', order.id, { reference: order.reference }, null);
    });
  }
  return due.length;
}
