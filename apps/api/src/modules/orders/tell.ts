import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { contactOf } from '../accounts/index.ts';
import { queueMessage, type Messages, type Template } from '../notifications/index.ts';
import { describeListings } from '../listings/index.ts';
import type { LotRow, OrderRow } from './tables.ts';

const DAY = 24 * 60;

/** Queues an SMS in this transaction. Someone who has deleted their account gets none. */
export async function tell<Name extends Template>(
  tx: Db,
  keys: Keys,
  userId: string,
  template: Name,
  /** The order or lot it is about. */
  about: string,
  params: Messages[Name]['params'],
  secret: Messages[Name]['secret'],
): Promise<void> {
  const contact = await contactOf(tx, userId);
  if (!contact) return;
  await queueMessage(tx, keys, {
    userId, ...contact, eventKey: `${template}:${about}`, template, params, secret, usefulForMinutes: DAY,
  });
}

/** What a farmer sold, in words. */
export async function soldIn(tx: Db, order: OrderRow, lot: LotRow) {
  const product = (await describeListings(tx, [lot.listingId])).get(lot.listingId)?.names.product;
  return { reference: order.reference, quantity: lot.quantity, nameEn: product?.nameEn ?? '', nameSw: product?.nameSw ?? '' };
}
