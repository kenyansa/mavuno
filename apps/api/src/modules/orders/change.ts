import { isHonest, pickupTime, type FarmerReason, type Pickup } from '@mavuno/shared';
import { and, eq } from 'drizzle-orm';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { receiverOf, tell } from '../accounts/index.ts';
import { readSettings } from '../admin/index.ts';
import { audit } from '../audit/index.ts';
import { closeIfSoldOut, lockForOrder, lowerBooked, pickupDays, releaseBooked } from '../listings/index.ts';
import { payBack, payFarmer } from '../payments/index.ts';
import { moveLot, ownLot, ownOrder, promisedPickups } from './lots.ts';
import { lots, type LotRow } from './tables.ts';
import { soldIn } from './tell.ts';

const HOUR = 3_600_000;
/** Until when a booking can be changed without anyone losing the deposit (rule B2). */
export const freeUntil = (lot: Pick<LotRow, 'pickupAt'>, hours: number): Date => new Date(lot.pickupAt.getTime() - hours * HOUR);

async function isFree(tx: Db, lot: LotRow): Promise<boolean> {
  const { free_change_hours: hours } = await readSettings(tx, 'free_change_hours');
  return new Date() < freeUntil(lot, hours);
}

function booked(lot: LotRow | undefined): LotRow {
  if (!lot) throw new Refusal(404, 'not_found');
  if (lot.status !== 'booked') throw new Refusal(409, 'lot_changed');
  return lot;
}

/**
 * The buyer will not come. Early, the deposit goes back; late, it goes to the farmer. The fee stays in
 * both cases. `refund` is what the buyer was told, in case the time passed while they were thinking.
 */
export async function cancelBooked(db: Db, keys: Keys, buyerId: string, orderId: string, lotId: string, refund: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    const { order, lots: all } = await ownOrder(tx, buyerId, orderId);
    const lot = booked(all.find((one) => one.id === lotId));
    if ((await isFree(tx, lot)) !== refund) throw new Refusal(409, 'lot_changed');
    await moveLot(tx, lot, { actorId: buyerId, to: 'cancelled_by_buyer', change: { brokenBy: refund ? null : 'buyer' }, details: { early: refund } });
    await releaseBooked(tx, lot.listingId, lot.quantity);
    if (refund) await payBack(tx, { orderId, lotId, depositCents: lot.depositCents, feeCents: 0, reason: 'buyer_cancelled' });
    else await payFarmer(tx, lot, await receiverOf(tx, lot.farmerId));
    await tell(tx, keys, lot.farmerId, 'buyer_cancelled', lotId, {
      ...(await soldIn(tx, order, lot)), depositCents: refund ? 0 : lot.depositCents,
    }, null);
  });
}

/** The farmer cannot deliver. The buyer gets everything back, and nobody else is offered this produce. */
export async function cancelByFarmer(db: Db, keys: Keys, farmerId: string, id: string, reason: FarmerReason): Promise<void> {
  await db.transaction(async (tx) => {
    const { order, lot: found } = await ownLot(tx, farmerId, id);
    const lot = booked(found);
    // A drought or a flood is nobody's fault, as long as the buyer hears of it in time.
    const brokenBy = isHonest(reason) && (await isFree(tx, lot)) ? null : 'farmer';
    await moveLot(tx, lot, { actorId: farmerId, to: 'cancelled_by_farmer', reason, change: { brokenBy } });
    await lowerBooked(tx, lot.listingId, lot.quantity);
    await closeIfSoldOut(tx, promisedPickups, lot.listingId);
    const { depositCents, feeCents } = lot;
    await payBack(tx, { orderId: order.id, lotId: id, depositCents, feeCents, reason: 'farmer_cancelled' });
    await tell(tx, keys, lot.buyerId, 'farmer_cancelled', id, { ...(await soldIn(tx, order, lot)), cents: depositCents + feeCents }, null);
  });
}

/** A part of an amount, in whole shillings. */
const share = (cents: number, part: number, whole: number): number => Math.round((cents * part) / whole / 100) * 100;

/** The harvest is smaller than hoped. The deposit and the fee shrink with it. */
export async function reduceLot(db: Db, keys: Keys, farmerId: string, id: string, quantity: number): Promise<void> {
  await db.transaction(async (tx) => {
    const { order, lot: found } = await ownLot(tx, farmerId, id);
    const lot = booked(found);
    if (quantity >= lot.quantity) throw new Refusal(400, 'invalid_input', ['quantity']);
    if (!(await isFree(tx, lot))) throw new Refusal(409, 'too_late_to_change');
    const depositCents = Math.max(100, share(lot.depositCents, quantity, lot.quantity));
    const feeCents = share(lot.feeCents, quantity, lot.quantity);
    const { rowCount } = await tx
      .update(lots)
      .set({ quantity, depositCents, feeCents })
      .where(and(eq(lots.id, id), eq(lots.status, 'booked'), eq(lots.quantity, lot.quantity)));
    if (!rowCount) throw new Refusal(409, 'lot_changed');
    await audit(tx, { actorId: farmerId, action: 'lot.reduced', entityType: 'lot', entityId: id, details: { quantity: [lot.quantity, quantity] } });
    await lowerBooked(tx, lot.listingId, lot.quantity - quantity);
    const back = { depositCents: lot.depositCents - depositCents, feeCents: lot.feeCents - feeCents };
    await payBack(tx, { orderId: order.id, lotId: id, ...back, reason: 'smaller_harvest' });
    await tell(tx, keys, lot.buyerId, 'lot_reduced', `${id}:${quantity}`, {
      ...(await soldIn(tx, order, lot)), quantity, before: lot.quantity, cents: back.depositCents + back.feeCents,
    }, null);
  });
}

/** Another day or hour, while there is still time (rule B2). */
export async function changePickup(db: Db, keys: Keys, buyerId: string, orderId: string, lotId: string, pickup: Pickup): Promise<void> {
  const pickupAt = pickupTime(pickup);
  await db.transaction(async (tx) => {
    const { order, lots: all } = await ownOrder(tx, buyerId, orderId);
    const lot = booked(all.find((one) => one.id === lotId));
    if (!(await isFree(tx, lot))) throw new Refusal(409, 'too_late_to_change');
    // The farmer cannot change the dates of the harvest in the meantime.
    await lockForOrder(tx, [lot.listingId]);
    const days = await pickupDays(tx, lot.listingId);
    const { pickup_hours_ahead: ahead } = await readSettings(tx, 'pickup_hours_ahead');
    const isPossible = pickup.day >= days.first && pickup.day <= days.last && pickupAt.getTime() >= Date.now() + ahead * HOUR;
    if (!isPossible) throw new Refusal(400, 'pickup_wrong', ['pickup']);
    const { rowCount } = await tx.update(lots).set({ pickupAt }).where(and(eq(lots.id, lotId), eq(lots.status, 'booked')));
    if (!rowCount) throw new Refusal(409, 'lot_changed');
    await audit(tx, {
      actorId: buyerId, action: 'lot.pickup_changed', entityType: 'lot', entityId: lotId,
      details: { pickupAt: [lot.pickupAt.toISOString(), pickupAt.toISOString()] },
    });
    await tell(tx, keys, lot.farmerId, 'pickup_changed', `${lotId}:${Date.now()}`, {
      ...(await soldIn(tx, order, lot)), pickupAt: pickupAt.toISOString(),
    }, null);
  });
}
