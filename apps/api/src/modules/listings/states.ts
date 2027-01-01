import { todayInKenya, type ConfirmHarvest, type SaveListing } from '@mavuno/shared';
import { and, eq, lt, sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { mayBegin } from '../accounts/index.ts';
import { audit } from '../audit/index.ts';
import { findProduct } from '../catalogue/index.ts';
import { lockListing } from './lock.ts';
import { keepPromises, type PromisedPickups } from './promises.ts';
import { bookable, checkDates, createListing } from './save.ts';
import { listings, type ListingRow } from './tables.ts';

type Status = ListingRow['status'];

/** Moves a listing from one status to the next, and writes it down. */
async function move(tx: Db, actorId: string, id: string, from: Status, to: Status, action: string, change: object = {}) {
  const { rowCount } = await tx
    .update(listings)
    .set({ ...change, status: to })
    .where(and(eq(listings.id, id), eq(listings.status, from)));
  if (!rowCount) throw new Refusal(409, 'listing_not_open');
  await audit(tx, { actorId, action, entityType: 'listing', entityId: id, fromStatus: from, toStatus: to });
}

/** The farmer has declared that the produce is theirs to sell, and safe (rules F1 and F7). */
export async function publishListing(db: Db, farmerId: string, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    await mayBegin(tx, farmerId);
    const listing = await lockListing(tx, farmerId, id);
    if (listing.status !== 'draft') throw new Refusal(409, 'listing_not_open');
    // A draft may be old: the product may have closed since, or the dates may be over.
    const product = await findProduct(tx, listing.productId);
    if (product?.status !== 'active') throw new Refusal(400, 'invalid_input', ['productId']);
    await checkDates(tx, listing);
    await move(tx, farmerId, id, 'draft', 'active', 'listing.published', { declaredAt: sql`now()` });
  });
}

/** Lists a harvest in one go, for a farmer who has just declared that it is theirs and safe. */
export const publishNew = (db: Db, farmerId: string, input: SaveListing): Promise<string> =>
  db.transaction(async (tx) => {
    const id = await createListing(tx, farmerId, input);
    await publishListing(tx, farmerId, id);
    return id;
  });

/** Ends a listing early. Promised produce must first be dealt with, one booking at a time. */
export async function withdrawListing(db: Db, promised: PromisedPickups, farmerId: string, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const listing = await lockListing(tx, farmerId, id);
    if (listing.quantityHeld > 0 || (await promised(tx, id))) throw new Refusal(409, 'quantity_promised');
    await move(tx, farmerId, id, 'active', 'withdrawn', 'listing.withdrawn');
  });
}

/** The harvest is certain now, so all of it can be booked. */
export async function confirmHarvest(
  db: Db,
  promised: PromisedPickups,
  farmerId: string,
  id: string,
  input: ConfirmHarvest,
): Promise<void> {
  await db.transaction(async (tx) => {
    const before = await lockListing(tx, farmerId, id);
    if (before.status !== 'active') throw new Refusal(409, 'listing_not_open');
    await checkDates(tx, input);
    await keepPromises(tx, promised, id, input);
    const { canConfirm, quantityBookable } = await bookable(tx, input, true);
    if (!canConfirm) throw new Refusal(409, 'too_early_to_confirm');
    if (before.quantityHeld + before.quantityBooked > quantityBookable) throw new Refusal(409, 'quantity_promised', ['quantity']);

    const { quantity, ...dates } = input;
    await tx
      .update(listings)
      .set({ ...dates, quantityEstimated: quantity, quantityBookable, harvestConfirmedAt: sql`now()` })
      .where(and(eq(listings.id, id), eq(listings.status, 'active')));
    await audit(tx, {
      actorId: farmerId,
      action: 'listing.harvest_confirmed',
      entityType: 'listing',
      entityId: id,
      details: { quantity: [before.quantityEstimated, quantity], harvestFrom: [before.harvestFrom, input.harvestFrom] },
    });
  });
}

/** Ends the listings whose last pickup date is over. Gives how many. Safe to repeat. */
export async function expireListings(db: Db): Promise<number> {
  return db.transaction(async (tx) => {
    const over = await tx
      .update(listings)
      .set({ status: 'expired' })
      .where(and(eq(listings.status, 'active'), lt(listings.lastPickupDate, todayInKenya())))
      .returning({ id: listings.id });
    for (const { id } of over) {
      await audit(tx, {
        actorId: null,
        action: 'listing.expired',
        entityType: 'listing',
        entityId: id,
        fromStatus: 'active',
        toStatus: 'expired',
      });
    }
    return over.length;
  });
}
