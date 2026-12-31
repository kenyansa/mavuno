import { and, eq } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { listings, type ListingRow } from './tables.ts';

/** Reads a farmer's own listing, and keeps everyone else from changing it until this transaction ends. */
export async function lockListing(tx: Db, farmerId: string, id: string): Promise<ListingRow> {
  const [listing] = await tx
    .select()
    .from(listings)
    .where(and(eq(listings.id, id), eq(listings.farmerId, farmerId)))
    .for('update');
  if (!listing) throw new Refusal(404, 'not_found');
  return listing;
}
