import { orderStage, valueOf, type Booking, type Lot, type Order, type OrderTerms } from '@mavuno/shared';
import { and, asc, desc, eq, getTableColumns, inArray } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { readSettings } from '../admin/index.ts';
import { describeListings } from '../listings/index.ts';
import { farmPlaces } from '../places/index.ts';
import { lots, orders, type LotRow, type OrderRow } from './tables.ts';

/** Lots in the words that both sides see. Contacts are not among them. */
async function describeLots<Row extends LotRow>(db: Db, rows: Row[]): Promise<{ row: Row; lot: Lot }[]> {
  const listings = await describeListings(db, rows.map((row) => row.listingId));
  const places = await farmPlaces(db, [...listings.values()].map((listing) => listing.farmId));
  return rows.map((row) => {
    const listing = listings.get(row.listingId);
    const place = listing && places.get(listing.farmId);
    // Foreign keys make sure of both.
    if (!listing || !place) throw new Error('A lot without its listing or farm');
    const valueCents = valueOf(row);
    const lot = {
      id: row.id,
      listingId: row.listingId,
      status: row.status,
      names: listing.names,
      varietyNote: listing.varietyNote,
      place,
      quantity: row.quantity,
      unitGrams: row.unitGrams,
      pricePerUnitCents: row.pricePerUnitCents,
      valueCents,
      depositCents: row.depositCents,
      balanceCents: Math.max(0, valueCents - row.depositCents),
      pickupAt: row.pickupAt.toISOString(),
      respondBy: row.respondBy.toISOString(),
    };
    return { row, lot };
  });
}

/** Lots that will not go on are no part of what an order costs. */
const GONE = new Set(['declined', 'expired', 'cancelled']);

async function readOrders(db: Db, rows: OrderRow[]): Promise<Order[]> {
  if (!rows.length) return [];
  const all = await db.select().from(lots).where(inArray(lots.orderId, rows.map((row) => row.id))).orderBy(asc(lots.id));
  const described = await describeLots(db, all);
  return rows.map((row) => {
    const own = described.filter((one) => one.row.orderId === row.id);
    const costing = own.map((one) => one.row).filter((lot) => !GONE.has(lot.status));
    return {
      id: row.id,
      reference: row.reference,
      createdAt: row.createdAt.toISOString(),
      stage: orderStage(own.map((one) => one.row.status)),
      paymentDueAt: row.paymentDueAt?.toISOString() ?? null,
      depositCents: costing.reduce((sum, lot) => sum + lot.depositCents, 0),
      feeCents: costing.reduce((sum, lot) => sum + lot.feeCents, 0),
      lots: own.map((one) => one.lot),
    };
  });
}

export async function orderTerms(db: Db): Promise<OrderTerms> {
  const settings = await readSettings(
    db, 'booking_fee_bps', 'booking_fee_min_cents', 'deposit_bps', 'farmer_answer_hours', 'payment_minutes',
  );
  return {
    feeRateBps: settings.booking_fee_bps,
    feeMinimumCents: settings.booking_fee_min_cents,
    depositRateBps: settings.deposit_bps,
    answerHours: settings.farmer_answer_hours,
    paymentMinutes: settings.payment_minutes,
  };
}

export const myOrders = async (db: Db, buyerId: string): Promise<Order[]> =>
  readOrders(db, await db.select().from(orders).where(eq(orders.buyerId, buyerId)).orderBy(desc(orders.createdAt)).limit(100));

export async function myOrder(db: Db, buyerId: string, id: string): Promise<Order> {
  const [order] = await readOrders(db, await db.select().from(orders).where(and(eq(orders.id, id), eq(orders.buyerId, buyerId))));
  if (!order) throw new Refusal(404, 'not_found');
  return order;
}

/** What buyers want from one farmer, or have booked. The newest first. */
export async function myBookings(db: Db, farmerId: string): Promise<Booking[]> {
  const rows = await db
    .select({ ...getTableColumns(lots), reference: orders.reference, paymentDueAt: orders.paymentDueAt })
    .from(lots)
    .innerJoin(orders, eq(orders.id, lots.orderId))
    .where(eq(lots.farmerId, farmerId))
    .orderBy(desc(lots.id))
    .limit(200);
  if (!rows.length) return [];
  return (await describeLots(db, rows)).map(({ row, lot }) => ({
    ...lot,
    reference: row.reference,
    paymentDueAt: row.paymentDueAt?.toISOString() ?? null,
  }));
}
