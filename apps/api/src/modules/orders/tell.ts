import type { Db } from '../../lib/db.ts';
import { describeListings } from '../listings/index.ts';
import type { LotRow, OrderRow } from './tables.ts';

/** What a farmer sold, in words. */
export async function soldIn(tx: Db, order: OrderRow, lot: LotRow) {
  const product = (await describeListings(tx, [lot.listingId])).get(lot.listingId)?.names.product;
  return { reference: order.reference, quantity: lot.quantity, nameEn: product?.nameEn ?? '', nameSw: product?.nameSw ?? '' };
}
