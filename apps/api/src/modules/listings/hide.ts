import { eq, sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { audit } from '../audit/index.ts';
import { describeListings } from './save.ts';
import { listings } from './tables.ts';

/** Whose listing it is, once others have been able to see it. */
export async function sellerOf(db: Db, id: string): Promise<string> {
  const [listing] = await db.select({ farmerId: listings.farmerId, status: listings.status }).from(listings).where(eq(listings.id, id));
  if (!listing || listing.status === 'draft') throw new Refusal(404, 'not_found');
  return listing.farmerId;
}

/** Locked first, so that hiding and showing at the same moment see each other. */
async function lockHidden(tx: Db, id: string): Promise<boolean> {
  const [listing] = await tx.select({ hiddenAt: listings.hiddenAt }).from(listings).where(eq(listings.id, id)).for('no key update');
  if (!listing) throw new Refusal(404, 'not_found');
  return listing.hiddenAt !== null;
}

/** Nobody new can find or order it. Gives what it sells, or null if it was hidden already. */
export async function hideListing(tx: Db, id: string): Promise<{ nameEn: string; nameSw: string } | null> {
  if (await lockHidden(tx, id)) return null;
  await tx.update(listings).set({ hiddenAt: sql`now()` }).where(eq(listings.id, id));
  await audit(tx, { actorId: null, action: 'listing.hidden', entityType: 'listing', entityId: id });
  const product = (await describeListings(tx, [id])).get(id)?.names.product;
  return { nameEn: product?.nameEn ?? '', nameSw: product?.nameSw ?? '' };
}

/** Lets it be found again, if nothing else speaks against it. */
export async function showListing(tx: Db, staffId: string, id: string, isSafe: () => Promise<boolean>): Promise<void> {
  if (!(await lockHidden(tx, id)) || !(await isSafe())) return;
  await tx.update(listings).set({ hiddenAt: null }).where(eq(listings.id, id));
  await audit(tx, { actorId: staffId, action: 'listing.shown', entityType: 'listing', entityId: id });
}
