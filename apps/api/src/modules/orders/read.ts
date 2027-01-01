import { NO_RECORD, orderStage, valueOf, type Booking, type Lot, type MoneyAttention, type Order, type OrderTerms, type Payout } from '@mavuno/shared';
import { and, asc, desc, eq, getTableColumns, gte, inArray } from 'drizzle-orm';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { peopleIn } from '../accounts/index.ts';
import { readSettings } from '../admin/index.ts';
import { describeListings } from '../listings/index.ts';
import { latestPayments, moneyAttention, payoutsOf } from '../payments/index.ts';
import { farmPins, farmPlaces } from '../places/index.ts';
import { openRatings, recordsOf } from '../trust/index.ts';
import { freeUntil } from './change.ts';
import { handoverCode } from './code.ts';
import { lots, orders, type LotRow, type OrderRow } from './tables.ts';

/** The two know each other from the deposit until some days after the end. */
const mayMeet = (row: LotRow, days: number): boolean =>
  !['offered', 'accepted', 'declined', 'expired', 'cancelled'].includes(row.status) &&
  (row.endedAt === null || row.endedAt.getTime() > Date.now() - days * 24 * 3_600_000);

/** Lots in words, for one of the two sides. This is the only place that gives anyone a contact or a pin. */
async function describeLots<Row extends LotRow>(db: Db, rows: Row[], reader: 'buyer' | 'farmer'): Promise<{ row: Row; lot: Lot }[]> {
  const { contact_days: days, free_change_hours: free, report_hours_before: early } = await readSettings(
    db, 'contact_days', 'free_change_hours', 'report_hours_before',
  );
  const others = rows.map((row) => (reader === 'buyer' ? row.farmerId : row.buyerId));
  const records = await recordsOf(db, others);
  const rateUntil = await openRatings(db, reader, rows);
  const met = rows.filter((row) => mayMeet(row, days));
  const people = await peopleIn(db, met.map((row) => (reader === 'buyer' ? row.farmerId : row.buyerId)));
  const listings = await describeListings(db, rows.map((row) => row.listingId));
  const places = await farmPlaces(db, [...listings.values()].map((listing) => listing.farmId));
  const pins = reader === 'buyer' ? await farmPins(db, met.map((row) => listings.get(row.listingId)?.farmId ?? '')) : null;
  return rows.map((row) => {
    const other = met.includes(row) ? people.get(reader === 'buyer' ? row.farmerId : row.buyerId) : undefined;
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
      quantityCollected: row.quantityCollected,
      pickupAt: row.pickupAt.toISOString(),
      freeUntil: freeUntil(row, free).toISOString(),
      respondBy: row.respondBy.toISOString(),
      reportFrom: freeUntil(row, early).toISOString(),
      hasProblem: row.disputedAt !== null,
      record: records.get(reader === 'buyer' ? row.farmerId : row.buyerId) ?? NO_RECORD,
      rateUntil: rateUntil.get(row.id)?.toISOString() ?? null,
      contact: other ? { ...other, pin: pins?.get(listing.farmId) ?? null } : null,
    };
    return { row, lot };
  });
}

/** Lots that did not go on are no part of what an order costs. */
const GONE = new Set(['declined', 'expired', 'cancelled', 'cancelled_by_buyer', 'cancelled_by_farmer', 'refunded']);

async function readOrders(db: Db, keys: Keys, rows: OrderRow[]): Promise<Order[]> {
  if (!rows.length) return [];
  const all = await db.select().from(lots).where(inArray(lots.orderId, rows.map((row) => row.id))).orderBy(asc(lots.id));
  const described = await describeLots(db, all, 'buyer');
  const payments = await latestPayments(db, rows.map((row) => row.id));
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
      payment: payments.get(row.id) ?? null,
      lots: own.map((one) => ({ ...one.lot, code: one.row.status === 'booked' ? handoverCode(keys, one.row.id) : null })),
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

export const myOrders = async (db: Db, keys: Keys, buyerId: string): Promise<Order[]> =>
  readOrders(db, keys, await db.select().from(orders).where(eq(orders.buyerId, buyerId)).orderBy(desc(orders.createdAt)).limit(100));

export async function myOrder(db: Db, keys: Keys, buyerId: string, id: string): Promise<Order> {
  const [order] = await readOrders(db, keys, await db.select().from(orders).where(and(eq(orders.id, id), eq(orders.buyerId, buyerId))));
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
  return (await describeLots(db, rows, 'farmer')).map(({ row, lot }) => ({
    ...lot,
    reference: row.reference,
    paymentDueAt: row.paymentDueAt?.toISOString() ?? null,
  }));
}

/** What people call the orders of these lots. */
export async function referencesOf(db: Db, lotIds: string[]): Promise<Map<string, string>> {
  const rows = await db
    .select({ id: lots.id, reference: orders.reference })
    .from(lots)
    .innerJoin(orders, eq(orders.id, lots.orderId))
    .where(inArray(lots.id, lotIds));
  return new Map(rows.map((row) => [row.id, row.reference]));
}

/** The deposits that went to a farmer, or are on their way. */
export async function myEarnings(db: Db, farmerId: string): Promise<Payout[]> {
  const paid = await payoutsOf(db, farmerId);
  const references = await referencesOf(db, paid.map((one) => one.lotId));
  return paid.map(({ lotId, ...payout }) => ({ ...payout, reference: references.get(lotId) ?? '' }));
}

/** Everything about orders and money that needs a person. */
export async function attention(db: Db): Promise<MoneyAttention> {
  const { handover_tries: tries } = await readSettings(db, 'handover_tries');
  const lockedLots = await db
    .select({ id: lots.id, reference: orders.reference })
    .from(lots)
    .innerJoin(orders, eq(orders.id, lots.orderId))
    .where(and(eq(lots.status, 'booked'), gte(lots.handoverAttempts, tries)));
  return { ...(await moneyAttention(db)), lockedLots };
}
