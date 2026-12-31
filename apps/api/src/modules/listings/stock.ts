import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { audit } from '../audit/index.ts';
import type { PromisedPickups } from './promises.ts';
import { listings } from './tables.ts';

/**
 * Keeps the farmers from changing these listings until this transaction ends, and gives who they are.
 * Always in the same order, so that two orders cannot wait for each other.
 */
export async function lockForOrder(tx: Db, ids: string[], /** "update" when stock will change too. */ strength: 'share' | 'update' = 'share'): Promise<Map<string, string>> {
  const rows = await tx.select({ id: listings.id, farmerId: listings.farmerId }).from(listings).where(inArray(listings.id, ids)).orderBy(asc(listings.id)).for(strength);
  return new Map(rows.map((row) => [row.id, row.farmerId]));
}

/**
 * Keeps produce for one buyer. The check and the change are one statement, which locks the row: whoever
 * comes second sees what the first one took. The database has the same rule as a constraint.
 */
export async function holdStock(tx: Db, id: string, quantity: number): Promise<void> {
  const { rowCount } = await tx
    .update(listings)
    .set({ quantityHeld: sql`${listings.quantityHeld} + ${quantity}` })
    .where(
      and(
        eq(listings.id, id),
        eq(listings.status, 'active'),
        isNull(listings.hiddenAt),
        sql`${listings.quantityHeld} + ${listings.quantityBooked} + ${quantity} <= ${listings.quantityBookable}`,
      ),
    );
  if (!rowCount) throw new Refusal(409, 'not_enough_left');
}

export async function releaseHeld(tx: Db, id: string, quantity: number): Promise<void> {
  await tx.update(listings).set({ quantityHeld: sql`${listings.quantityHeld} - ${quantity}` }).where(eq(listings.id, id));
}

/** The deposit has been paid, so what was held is now booked. */
export async function bookHeld(tx: Db, id: string, quantity: number): Promise<void> {
  await tx
    .update(listings)
    .set({ quantityHeld: sql`${listings.quantityHeld} - ${quantity}`, quantityBooked: sql`${listings.quantityBooked} + ${quantity}` })
    .where(eq(listings.id, id));
}

/** A booking has ended without a pickup, so others can have it. */
export async function releaseBooked(tx: Db, id: string, quantity: number): Promise<void> {
  await tx.update(listings).set({ quantityBooked: sql`${listings.quantityBooked} - ${quantity}` }).where(eq(listings.id, id));
}

/** The farmer does not have this much after all. It is no longer booked, and nobody else can book it either. */
export async function lowerBooked(tx: Db, id: string, quantity: number): Promise<void> {
  await tx
    .update(listings)
    .set({
      quantityBooked: sql`${listings.quantityBooked} - ${quantity}`, quantityBookable: sql`${listings.quantityBookable} - ${quantity}`,
    })
    .where(eq(listings.id, id));
}

/** The days on which this harvest can be collected. */
export async function pickupDays(tx: Db, id: string): Promise<{ first: string; last: string }> {
  const [row] = await tx.select({ first: listings.harvestFrom, last: listings.lastPickupDate }).from(listings).where(eq(listings.id, id));
  if (!row) throw new Refusal(404, 'not_found');
  return row;
}

/** Closes a listing once all of a certain harvest has been collected. */
export async function closeIfSoldOut(tx: Db, promised: PromisedPickups, id: string): Promise<void> {
  // Locked, so that of two pickups at the same moment, the second one sees the first.
  const [row] = await tx.select().from(listings).where(eq(listings.id, id)).for('update');
  const isSoldOut = row?.status === 'active' && row.harvestConfirmedAt && row.quantityBooked > 0 && row.quantityBooked === row.quantityBookable;
  if (!isSoldOut || (await promised(tx, id))) return;
  await tx.update(listings).set({ status: 'closed' }).where(and(eq(listings.id, id), eq(listings.status, 'active')));
  await audit(tx, { actorId: null, action: 'listing.sold_out', entityType: 'listing', entityId: id, fromStatus: 'active', toStatus: 'closed' });
}
