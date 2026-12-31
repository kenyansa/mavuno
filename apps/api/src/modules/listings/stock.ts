import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { listings } from './tables.ts';

/**
 * Keeps the farmers from changing these listings until this transaction ends, and gives who they are.
 * Always in the same order, so that two orders cannot wait for each other.
 */
export async function lockForOrder(tx: Db, ids: string[]): Promise<Map<string, string>> {
  const rows = await tx.select({ id: listings.id, farmerId: listings.farmerId }).from(listings).where(inArray(listings.id, ids)).orderBy(asc(listings.id)).for('share');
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
