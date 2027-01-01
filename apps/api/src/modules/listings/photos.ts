import { MAX_PHOTOS } from '@mavuno/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { audit } from '../audit/index.ts';
import { lockListing } from './lock.ts';
import type { PhotoStore } from './photo-store.ts';
import { preparePicture } from './picture.ts';
import { listingPhotos, listings } from './tables.ts';

/** The photos of each of these listings, in the order they are shown. */
export async function photosOf(db: Db, listingIds: string[]): Promise<Map<string, string[]>> {
  const rows = await db
    .select({ id: listingPhotos.id, listingId: listingPhotos.listingId })
    .from(listingPhotos)
    .where(inArray(listingPhotos.listingId, listingIds))
    .orderBy(listingPhotos.position);
  return new Map(listingIds.map((id) => [id, rows.filter((row) => row.listingId === id).map((row) => row.id)]));
}

/** Locks a listing whose photos may still change. */
async function lockOpenListing(tx: Db, farmerId: string, listingId: string): Promise<void> {
  const { status } = await lockListing(tx, farmerId, listingId);
  if (status !== 'draft' && status !== 'active') throw new Refusal(409, 'listing_not_open');
}

export async function addPhoto(db: Db, store: PhotoStore, farmerId: string, listingId: string, file: Buffer): Promise<string> {
  // Before the hard work, and again below: the lock should not be held while a picture is drawn.
  await db.transaction((tx) => lockOpenListing(tx, farmerId, listingId));
  const { picture, fingerprint } = await preparePicture(file);
  const storageKey = await store.save(picture);
  try {
    return await db.transaction(async (tx) => {
      await lockOpenListing(tx, farmerId, listingId);
      const taken = await tx
        .select({ position: listingPhotos.position })
        .from(listingPhotos)
        .where(eq(listingPhotos.listingId, listingId));
      const free = Array.from({ length: MAX_PHOTOS }, (_, index) => index + 1).find(
        (position) => !taken.some((photo) => photo.position === position),
      );
      if (!free) throw new Refusal(409, 'too_many_photos');
      const [added] = await tx
        .insert(listingPhotos)
        .values({ listingId, position: free, storageKey, contentHash: fingerprint })
        .returning({ id: listingPhotos.id });
      await audit(tx, { actorId: farmerId, action: 'listing.photo_added', entityType: 'listing', entityId: listingId });
      return added?.id ?? '';
    });
  } catch (error) {
    await store.remove(storageKey);
    throw error;
  }
}

export async function removePhoto(db: Db, store: PhotoStore, farmerId: string, listingId: string, id: string): Promise<void> {
  const storageKey = await db.transaction(async (tx) => {
    await lockOpenListing(tx, farmerId, listingId);
    const [removed] = await tx
      .delete(listingPhotos)
      .where(and(eq(listingPhotos.id, id), eq(listingPhotos.listingId, listingId)))
      .returning({ storageKey: listingPhotos.storageKey });
    if (!removed) throw new Refusal(404, 'not_found');
    await audit(tx, { actorId: farmerId, action: 'listing.photo_removed', entityType: 'listing', entityId: listingId });
    return removed.storageKey;
  });
  // Last, because a file cannot be brought back if the transaction fails. A file left behind harms nobody.
  await store.remove(storageKey);
}

/** A photo of any listing. Whoever calls this first makes sure that the listing may be seen. */
export async function readPhoto(db: Db, store: PhotoStore, listingId: string, id: string): Promise<Buffer> {
  const [photo] = await db
    .select({ storageKey: listingPhotos.storageKey })
    .from(listingPhotos)
    .where(and(eq(listingPhotos.id, id), eq(listingPhotos.listingId, listingId)));
  if (!photo) throw new Refusal(404, 'not_found');
  return store.read(photo.storageKey);
}

/** A photo of the farmer's own listing, whatever its status. */
export async function ownPhoto(db: Db, store: PhotoStore, farmerId: string, listingId: string, id: string): Promise<Buffer> {
  const own = and(eq(listings.id, listingId), eq(listings.farmerId, farmerId));
  if (!(await db.$count(listings, own))) throw new Refusal(404, 'not_found');
  return readPhoto(db, store, listingId, id);
}

/** Rule F8: farmers whose new photos are copies of photos that someone else added before. */
export async function copiedPhotos(db: Db, days: number): Promise<{ userId: string; otherUserId: string; times: number }[]> {
  const { rows } = await db.execute<{ userId: string; otherUserId: string; times: number }>(sql`
    SELECT copier.farmer_id AS "userId", owner.farmer_id AS "otherUserId", count(DISTINCT copy.id)::int AS times
    FROM listing_photos copy
    JOIN listings copier ON copier.id = copy.listing_id
    JOIN listing_photos original ON original.content_hash = copy.content_hash AND original.id < copy.id
    JOIN listings owner ON owner.id = original.listing_id AND owner.farmer_id <> copier.farmer_id
    WHERE copy.created_at > now() - make_interval(days => ${days})
    GROUP BY copier.farmer_id, owner.farmer_id`);
  return rows;
}
