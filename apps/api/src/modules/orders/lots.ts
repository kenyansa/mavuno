import type { LotStatus } from '@mavuno/shared';
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { audit } from '../audit/index.ts';
import { lots, orders, type LotRow, type OrderRow } from './tables.ts';

/** Lots in these states can still lead to a pickup. */
export const OPEN = ['offered', 'accepted', 'booked', 'disputed'] as const satisfies LotStatus[];

/** Whoever changes a lot locks its order first, so that two farmers who answer at the same moment see each other's answer. */
export async function lockOrder(tx: Db, id: string): Promise<{ order: OrderRow; lots: LotRow[] }> {
  const [order] = await tx.select().from(orders).where(eq(orders.id, id)).for('update');
  if (!order) throw new Refusal(404, 'not_found');
  return { order, lots: await tx.select().from(lots).where(eq(lots.orderId, id)).orderBy(asc(lots.listingId)) };
}

export async function ownOrder(tx: Db, buyerId: string, id: string): Promise<{ order: OrderRow; lots: LotRow[] }> {
  const locked = await lockOrder(tx, id);
  if (locked.order.buyerId !== buyerId) throw new Refusal(404, 'not_found');
  return locked;
}

/** A farmer's own lot, with the rest of its order. */
export async function ownLot(tx: Db, farmerId: string, id: string): Promise<{ order: OrderRow; lot: LotRow; lots: LotRow[] }> {
  const [found] = await tx.select({ orderId: lots.orderId }).from(lots).where(and(eq(lots.id, id), eq(lots.farmerId, farmerId)));
  if (!found) throw new Refusal(404, 'not_found');
  const locked = await lockOrder(tx, found.orderId);
  const lot = locked.lots.find((one) => one.id === id);
  if (!lot) throw new Refusal(404, 'not_found');
  return { ...locked, lot };
}

type LotChange = Parameters<ReturnType<typeof changeLots>['set']>[0];
const changeLots = (tx: Db) => tx.update(lots);

interface Move {
  /** Empty when the system did it. */
  actorId: string | null;
  to: LotStatus;
  change?: LotChange;
  reason?: string;
  details?: Record<string, unknown>;
}

/** Moves a lot from the status it was read in to the next, and writes it down. */
export async function moveLot(tx: Db, lot: LotRow, { actorId, to, change = {}, reason, details }: Move): Promise<void> {
  const isOpen = (OPEN as readonly LotStatus[]).includes(to);
  const { rowCount } = await changeLots(tx)
    .set({ ...change, status: to, endedAt: isOpen ? null : sql`now()` })
    .where(and(eq(lots.id, lot.id), eq(lots.status, lot.status)));
  if (!rowCount) throw new Refusal(409, 'lot_changed');
  await audit(tx, {
    actorId,
    action: 'lot.status_changed',
    entityType: 'lot',
    entityId: lot.id,
    fromStatus: lot.status,
    toStatus: to,
    ...(reason ? { reason } : {}),
    ...(details ? { details } : {}),
  });
}

/** A lot that one of its two sides may say something about. Anyone else is told that there is none. */
export async function lotOf(db: Db, userId: string, id: string) {
  const [lot] = await db
    .select({ buyerId: lots.buyerId, farmerId: lots.farmerId, listingId: lots.listingId, status: lots.status, endedAt: lots.endedAt, brokenBy: lots.brokenBy })
    .from(lots)
    .where(and(eq(lots.id, id), or(eq(lots.buyerId, userId), eq(lots.farmerId, userId))));
  return lot ?? null;
}

/** Who the two sides are, for staff who have to talk about a breach with one of them. */
export async function sidesOf(db: Db, id: string): Promise<{ buyer: string; farmer: string } | null> {
  const [lot] = await db.select({ buyer: lots.buyerId, farmer: lots.farmerId }).from(lots).where(eq(lots.id, id));
  return lot ?? null;
}

/** The days on which someone may still come to a listing's farm. */
export async function promisedPickups(tx: Db, listingId: string): Promise<{ first: string; last: string } | null> {
  const day = sql`(${lots.pickupAt} AT TIME ZONE 'Africa/Nairobi')::date`;
  const [days] = await tx
    .select({ first: sql<string | null>`min(${day})::text`, last: sql<string | null>`max(${day})::text` })
    .from(lots)
    .where(and(eq(lots.listingId, listingId), inArray(lots.status, [...OPEN])));
  return days?.first && days.last ? { first: days.first, last: days.last } : null;
}

/** For the demo's visitors, who cannot wait for the day: a booked pickup was two hours ago. */
export async function bringForward(db: Db, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { rowCount } = await changeLots(tx)
      .set({ pickupAt: sql`now() - interval '2 hours'` })
      .where(and(eq(lots.id, id), eq(lots.status, 'booked'), sql`${lots.pickupAt} > now()`));
    if (rowCount) await audit(tx, { actorId: null, action: 'lot.brought_forward', entityType: 'lot', entityId: id });
  });
}
