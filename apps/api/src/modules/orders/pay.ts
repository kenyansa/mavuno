import { valueOf } from '@mavuno/shared';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { contactOf, peopleIn, tell } from '../accounts/index.ts';
import { bookHeld, describeListings, holdStock } from '../listings/index.ts';
import { hasOpenPayment, recordBooking, requestPayment, returnPayment, type PaymentRow } from '../payments/index.ts';
import { farmPlaces } from '../places/index.ts';
import { handoverCode, hashCode } from './code.ts';
import { lockOrder, moveLot, ownOrder } from './lots.ts';
import type { LotRow, OrderRow } from './tables.ts';
import { soldIn } from './tell.ts';

const costOf = (lots: LotRow[]): number => lots.reduce((sum, lot) => sum + lot.depositCents + lot.feeCents, 0);

/** Asks for the deposit and the fee on the buyer's own phone. */
export async function payOrder(db: Db, buyerId: string, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { order, lots } = await ownOrder(tx, buyerId, id);
    const accepted = lots.filter((lot) => lot.status === 'accepted');
    if (!accepted.length || !order.paymentDueAt || order.paymentDueAt <= new Date()) throw new Refusal(409, 'lot_changed');
    if (await hasOpenPayment(tx, id)) throw new Refusal(409, 'payment_open');
    const contact = await contactOf(tx, buyerId);
    if (!contact) throw new Refusal(409, 'account_blocked');
    await requestPayment(tx, { orderId: id, buyerId, phone: contact.phone, amountCents: costOf(accepted) });
  });
}

/** The money is here. Books what it was for, or sends all of it back. */
export async function orderPaid(tx: Db, keys: Keys, payment: PaymentRow): Promise<void> {
  const { order, lots } = await lockOrder(tx, payment.orderId);
  const onTime = lots.filter((lot) => lot.status === 'accepted');
  // The time to pay was over, but perhaps nobody else has taken the produce since.
  const late = lots.filter((lot) => lot.status === 'expired' && lot.acceptedAt && lot.pickupAt > new Date());
  const paidFor = onTime.length ? onTime : late;

  let booked = paidFor.length > 0 && costOf(paidFor) === payment.amountCents;
  if (booked && !onTime.length) booked = await holdAgain(tx, late);
  if (!booked) {
    await returnPayment(tx, payment);
    await tell(tx, keys, order.buyerId, 'payment_late', payment.id, { reference: order.reference, cents: payment.amountCents }, null);
    return;
  }
  await recordBooking(tx, payment, paidFor);
  for (const lot of paidFor) await book(tx, keys, order, lot);
}

/** All of it or nothing: a buyer who paid for three farmers may have no use for one. */
async function holdAgain(tx: Db, lots: LotRow[]): Promise<boolean> {
  try {
    await tx.transaction(async (part) => {
      for (const lot of lots) await holdStock(part, lot.listingId, lot.quantity);
    });
    return true;
  } catch (error) {
    if (error instanceof Refusal) return false;
    throw error;
  }
}

/** From here on, the two know who the other is. */
async function book(tx: Db, keys: Keys, order: OrderRow, lot: LotRow): Promise<void> {
  const code = handoverCode(keys, lot.id);
  await moveLot(tx, lot, { actorId: null, to: 'booked', change: { handoverCodeHash: hashCode(keys, lot.id, code) } });
  await bookHeld(tx, lot.listingId, lot.quantity);

  const people = await peopleIn(tx, [lot.buyerId, lot.farmerId]);
  const [buyer, farmer] = [people.get(lot.buyerId), people.get(lot.farmerId)];
  const sold = await soldIn(tx, order, lot);
  const farmId = (await describeListings(tx, [lot.listingId])).get(lot.listingId)?.farmId ?? '';
  const ward = (await farmPlaces(tx, [farmId])).get(farmId)?.ward ?? '';
  const params = { ...sold, pickupAt: lot.pickupAt.toISOString(), balanceCents: Math.max(0, valueOf(lot) - lot.depositCents) };
  await tell(tx, keys, lot.farmerId, 'lot_booked_farmer', lot.id, params, { name: buyer?.name ?? '', phone: buyer?.phone ?? '' });
  await tell(tx, keys, lot.buyerId, 'lot_booked_buyer', lot.id, { ...params, ward }, {
    name: farmer?.name ?? '', phone: farmer?.phone ?? '', code,
  });
}
