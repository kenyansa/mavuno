import { MAX_PHOTOS } from '@mavuno/shared';
import { and, eq } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { audit } from '../audit/index.ts';
import type { PhotoStore } from './photo-store.ts';
import { preparePicture } from './picture.ts';
import { lockListing } from './save.ts';
import { listingPhotos, listings } from './tables.ts';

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

/** A photo of the farmer's own listing. Buyers get their own way to see photos with browsing, in phase 2. */
export async function ownPhoto(db: Db, store: PhotoStore, farmerId: string, listingId: string, id: string): Promise<Buffer> {
  const [photo] = await db
    .select({ storageKey: listingPhotos.storageKey })
    .from(listingPhotos)
    .innerJoin(listings, eq(listings.id, listingPhotos.listingId))
    .where(and(eq(listingPhotos.id, id), eq(listingPhotos.listingId, listingId), eq(listings.farmerId, farmerId)));
  if (!photo) throw new Refusal(404, 'not_found');
  return store.read(photo.storageKey);
}
