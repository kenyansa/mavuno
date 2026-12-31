import { and, eq, inArray } from 'drizzle-orm';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { tell } from '../accounts/index.ts';
import { takeLateHarvests } from '../listings/index.ts';
import { lots, orders } from './tables.ts';
import { soldIn } from './tell.ts';

/** Tells buyers when a farmer has not confirmed the harvest they booked, before they travel for nothing. Safe to repeat. */
export async function warnOfLateHarvests(db: Db, keys: Keys): Promise<number> {
  return db.transaction(async (tx) => {
    const late = await takeLateHarvests(tx, keys);
    const waiting = await tx
      .select({ order: orders, lot: lots })
      .from(lots)
      .innerJoin(orders, eq(orders.id, lots.orderId))
      .where(and(inArray(lots.listingId, late), eq(lots.status, 'booked')));
    for (const { order, lot } of waiting) {
      await tell(tx, keys, lot.buyerId, 'harvest_not_confirmed', lot.id, { ...(await soldIn(tx, order, lot)), pickupAt: lot.pickupAt.toISOString() }, null);
    }
    return late.length;
  });
}
