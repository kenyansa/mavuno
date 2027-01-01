import { randomInt } from 'node:crypto';
import { pickupTime, valueOf, withCharges, type PlaceOrder } from '@mavuno/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { mayBegin, sharesPhone, tell, trustOf } from '../accounts/index.ts';
import { readSettings } from '../admin/index.ts';
import { audit } from '../audit/index.ts';
import { lockForOrder } from '../listings/index.ts';
import { listingPage } from '../matching/index.ts';
import { acceptLot, afterAnswers } from './answer.ts';
import { OPEN } from './lots.ts';
import { lots, orders } from './tables.ts';
import { soldIn } from './tell.ts';

const HOUR = 3_600_000;
/** Without 0, 1, I, L and O, which look alike when someone reads them out. */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const newReference = () => `MV-${Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join('')}`;

/** Asks one or more farmers to sell. Nothing is held yet: that begins when a farmer accepts. */
export async function placeOrder(db: Db, keys: Keys, buyerId: string, input: PlaceOrder): Promise<string> {
  return db.transaction(async (tx) => {
    const { order, added, respondBy } = await writeOrder(tx, buyerId, input, null);
    for (const lot of added) {
      await tell(tx, keys, lot.farmerId, 'lot_offered', lot.id, {
        ...(await soldIn(tx, order, lot)), pickupAt: lot.pickupAt.toISOString(), respondBy: respondBy.toISOString(),
      }, null);
    }
    return order.id;
  });
}

interface OfferedOrder extends PlaceOrder {
  requestId: string;
  lots: (PlaceOrder['lots'][number] & { offerId: string })[];
}
/** The farmers offered this themselves, so the quantity is held at once and the buyer's time to pay begins. */
export async function orderOffered(tx: Db, keys: Keys, buyerId: string, input: OfferedOrder): Promise<string> {
  const { order, added } = await writeOrder(tx, buyerId, input, input.requestId);
  for (const lot of added) await acceptLot(tx, lot);
  await afterAnswers(tx, keys, order);
  for (const lot of added) {
    await tell(tx, keys, lot.farmerId, 'offer_accepted', lot.id, { ...(await soldIn(tx, order, lot)), pickupAt: lot.pickupAt.toISOString() }, null);
  }
  return order.id;
}

/** Checks an order and saves it. With a request, the prices are those that the farmers offered. */
async function writeOrder(tx: Db, buyerId: string, input: Omit<PlaceOrder, 'lots'> & { lots: (PlaceOrder['lots'][number] & { offerId?: string })[] }, requestId: string | null) {
  await mayBegin(tx, buyerId);
  const settings = await readSettings(
    tx,
    'booking_fee_bps', 'booking_fee_min_cents', 'deposit_bps', 'farmer_answer_hours', 'payment_minutes', 'pickup_hours_ahead',
    'lots_per_order', 'unpaid_orders_per_buyer', 'open_order_cents_new', 'open_order_cents_verified', 'open_order_cents_trusted',
  );
  if (input.lots.length > settings.lots_per_order) throw new Refusal(400, 'invalid_input', ['lots']);
  const pickupAt = pickupTime(input.pickup);
  const now = Date.now();
  if (pickupAt.getTime() < now + settings.pickup_hours_ahead * HOUR) throw new Refusal(400, 'pickup_wrong', ['pickup']);
  // Always early enough that there is still time to pay before the pickup.
  const respondBy = new Date(
    Math.min(now + settings.farmer_answer_hours * HOUR, pickupAt.getTime() - settings.payment_minutes * 60_000),
  );

  // One buyer's orders wait for each other, or many at once would all pass the limits.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('orders ' || ${buyerId}::text, 0))`);
  const farmers = await lockForOrder(tx, input.lots.map((lot) => lot.listingId), requestId ? 'update' : 'share');
  const wanted = [];
  for (const { listingId, quantity, pricePerUnitCents, offerId = null } of input.lots) {
    // The same rules as search: whatever a buyer cannot find cannot be ordered.
    const listing = await listingPage(tx, listingId, input.wardId);
    const farmerId = farmers.get(listingId);
    if (!farmerId) throw new Refusal(404, 'not_found');
    if (farmerId === buyerId) throw new Refusal(409, 'own_harvest');
    if (listing.tooFar) throw new Refusal(409, 'too_far');
    if (!offerId && listing.pricePerUnitCents !== pricePerUnitCents) throw new Refusal(409, 'price_changed');
    if (listing.quantityFree < quantity) throw new Refusal(409, 'not_enough_left');
    if (input.pickup.day < listing.harvestFrom || input.pickup.day > listing.lastPickupDate) {
      throw new Refusal(400, 'pickup_wrong', ['pickup']);
    }
    wanted.push({ listingId, farmerId, offerId, quantity, pricePerUnitCents, unitGrams: listing.unitGrams });
  }
  if (await sharesPhone(tx, buyerId, wanted.map((lot) => lot.farmerId))) throw new Refusal(409, 'own_harvest');

  const open = await tx
    .select({ orderId: lots.orderId, status: lots.status, quantity: lots.quantity, pricePerUnitCents: lots.pricePerUnitCents })
    .from(lots)
    .where(and(eq(lots.buyerId, buyerId), inArray(lots.status, [...OPEN])));
  const unpaid = new Set(open.filter((lot) => lot.status === 'offered' || lot.status === 'accepted').map((lot) => lot.orderId));
  if (unpaid.size >= settings.unpaid_orders_per_buyer) throw new Refusal(409, 'too_many_unpaid');
  const value = [...open, ...wanted].reduce((sum, lot) => sum + valueOf(lot), 0);
  if (value > settings[`open_order_cents_${await trustOf(tx, buyerId)}`]) throw new Refusal(409, 'order_too_large');

  const rates = {
    feeRateBps: settings.booking_fee_bps,
    feeMinimumCents: settings.booking_fee_min_cents,
    depositRateBps: settings.deposit_bps,
  };
  // Two orders with the same reference are very unlikely, and then the second simply gets another.
  let order;
  while (!order) [order] = await tx.insert(orders).values({ reference: newReference(), buyerId, requestId, ...rates }).onConflictDoNothing().returning();
  const orderId = order.id;
  const added = await tx
    .insert(lots)
    .values(withCharges(wanted, rates).map((lot) => ({ ...lot, orderId, buyerId, pickupAt, respondBy })))
    .returning();
  for (const lot of added) {
    await audit(tx, { actorId: buyerId, action: 'lot.offered', entityType: 'lot', entityId: lot.id, toStatus: 'offered' });
  }
  return { order, added, respondBy };
}
