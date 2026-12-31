import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';

/**
 * The first and last day on which someone may still come to collect from a listing, or null when nobody
 * will. Bookings belong to the orders module, which uses this one, so the app passes it in.
 */
export type PromisedPickups = (tx: Db, listingId: string) => Promise<{ first: string; last: string } | null>;

/** Someone has planned a trip for that day. The two must agree on another day first. */
export async function keepPromises(
  tx: Db,
  promised: PromisedPickups,
  id: string,
  dates: { harvestFrom: string; lastPickupDate: string },
): Promise<void> {
  const days = await promised(tx, id);
  if (days && (days.first < dates.harvestFrom || days.last > dates.lastPickupDate)) {
    throw new Refusal(409, 'pickup_promised', [days.first < dates.harvestFrom ? 'harvestFrom' : 'lastPickupDate']);
  }
}
