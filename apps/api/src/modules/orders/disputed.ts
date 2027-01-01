import type { DisputedLot, Outcome, Side } from '@mavuno/shared';
import { shareOut } from '@mavuno/shared';
import { and, eq, inArray, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { receiverOf, tell } from '../accounts/index.ts';
import { closeIfSoldOut, describeListings } from '../listings/index.ts';
import { payBack, payFarmer } from '../payments/index.ts';
import { lockOrder, moveLot, promisedPickups } from './lots.ts';
import { lots, orders, type BrokenBy } from './tables.ts';
import { soldIn } from './tell.ts';

// What disputes need from orders. They never touch a lot themselves.

/** A lot and which side of it someone is on. Anyone else is told that there is none. */
export async function lotInDispute(db: Db, userId: string, lotId: string): Promise<{ lot: DisputedLot; side: Side }> {
  const [row] = await db.select({ buyerId: lots.buyerId, farmerId: lots.farmerId }).from(lots).where(eq(lots.id, lotId));
  const lot = (await lotsInWords(db, [lotId])).get(lotId);
  const side = row?.buyerId === userId ? 'buyer' : row?.farmerId === userId ? 'farmer' : null;
  if (!lot || !side) throw new Refusal(404, 'not_found');
  return { lot, side };
}

/** Lots in words, without saying who is in them. */
export async function lotsInWords(db: Db, ids: string[]): Promise<Map<string, DisputedLot>> {
  const rows = await db.select().from(lots).innerJoin(orders, eq(orders.id, lots.orderId)).where(inArray(lots.id, ids));
  const listings = await describeListings(db, rows.map((row) => row.lots.listingId));
  return new Map(
    rows.map(({ lots: lot, orders: { reference } }) => {
      const names = listings.get(lot.listingId)?.names;
      if (!names) throw new Error('A lot without its listing');
      const { id, orderId, status, quantity, pricePerUnitCents, depositCents, feeCents } = lot;
      return [id, { id, orderId, reference, status, names, quantity, pricePerUnitCents, depositCents, feeCents, pickupAt: lot.pickupAt.toISOString() }];
    }),
  );
}

async function lockLot(tx: Db, lotId: string) {
  const [found] = await tx.select({ orderId: lots.orderId }).from(lots).where(eq(lots.id, lotId));
  if (!found) throw new Refusal(404, 'not_found');
  const { order, lots: all } = await lockOrder(tx, found.orderId);
  const lot = all.find((one) => one.id === lotId);
  if (!lot) throw new Refusal(404, 'not_found');
  return { order, lot };
}

/** Holds the deposit until the dispute ends. Gives who the two sides are, and the lot in words for an SMS. */
export async function freezeLot(tx: Db, actorId: string | null, lotId: string) {
  const { order, lot } = await lockLot(tx, lotId);
  if (lot.status !== 'booked') throw new Refusal(409, 'lot_changed');
  await moveLot(tx, lot, { actorId, to: 'disputed', change: { disputedAt: sql`now()` } });
  return { buyerId: lot.buyerId, farmerId: lot.farmerId, listingId: lot.listingId, sold: await soldIn(tx, order, lot) };
}

interface Settlement {
  outcome: Outcome;
  farmerShareCents: number;
  /** Who did not keep to the agreement, as far as anyone can tell. */
  brokenBy: BrokenBy;
  decidedBy: string;
  checkedBy: string | null;
}
/** Ends a disputed lot, and sends each side its part of the money. */
export async function settleLot(tx: Db, lotId: string, { outcome, farmerShareCents, brokenBy, decidedBy, checkedBy }: Settlement): Promise<void> {
  const { order, lot } = await lockLot(tx, lotId);
  if (lot.status !== 'disputed') throw new Refusal(409, 'lot_changed');
  const { farmerCents, depositBack, feeBack } = shareOut(lot, farmerShareCents);
  if (depositBack < 0) throw new Error('More for the farmer than the deposit');
  await moveLot(tx, lot, { actorId: decidedBy, to: outcome, change: { brokenBy }, details: { farmerCents, depositBack, feeBack } });
  if (farmerCents) await payFarmer(tx, { id: lotId, depositCents: farmerCents }, await receiverOf(tx, lot.farmerId));
  await payBack(tx, {
    orderId: order.id, lotId, depositCents: depositBack, feeCents: feeBack, reason: 'dispute', requestedBy: decidedBy, approvedBy: checkedBy,
  });
  // The produce stays counted as sold: whatever became of it, nobody should be promised it again.
  await closeIfSoldOut(tx, promisedPickups, lot.listingId);
}

/** Asks both sides how it went, some time after a pickup that nobody has said anything about. Safe to repeat. */
export async function askAboutPickups(db: Db, keys: Keys, hoursAfter: number): Promise<number> {
  return db.transaction(async (tx) => {
    const asked = await tx
      .update(lots)
      .set({ pickupAskedAt: sql`now()` })
      .where(and(eq(lots.status, 'booked'), isNull(lots.pickupAskedAt), lte(lots.pickupAt, sql`now() - make_interval(hours => ${hoursAfter})`)))
      .returning();
    for (const lot of asked) {
      const [order] = await tx.select().from(orders).where(eq(orders.id, lot.orderId));
      if (!order) throw new Error('A lot without its order');
      const sold = await soldIn(tx, order, lot);
      await tell(tx, keys, lot.farmerId, 'how_was_pickup_farmer', lot.id, sold, null);
      await tell(tx, keys, lot.buyerId, 'how_was_pickup_buyer', lot.id, sold, null);
    }
    return asked.length;
  });
}

/** Lots whose two sides were asked this long ago, and have still said nothing. */
export async function silentLots(db: Db, hours: number): Promise<string[]> {
  const rows = await db
    .select({ id: lots.id })
    .from(lots)
    .where(and(eq(lots.status, 'booked'), isNotNull(lots.pickupAskedAt), lte(lots.pickupAskedAt, sql`now() - make_interval(hours => ${hours})`)));
  return rows.map((row) => row.id);
}
