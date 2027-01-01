import { NO_RECORD, type ListingPage, type Point, type PublicListing } from '@mavuno/shared';
import { eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { allProducts } from '../catalogue/index.ts';
import { photosOf, readPhoto, type PhotoStore } from '../listings/index.ts';
import { describeWards, wardCentre, wardCentres } from '../places/index.ts';
import { recordsOf } from '../trust/index.ts';
import { searchable } from './view.ts';

/** Listings with everything a buyer sees, by ID. One that closed a moment ago is left out. */
export async function readShown(db: Db, ids: string[]): Promise<Map<string, PublicListing>> {
  const rows = await db.select().from(searchable).where(inArray(searchable.id, ids));
  const photos = await photosOf(db, ids);
  const places = await describeWards(db, rows.map((row) => row.wardId));
  const records = await recordsOf(db, rows.map((row) => row.farmerId));
  const centres = await wardCentres(db, rows.map((row) => row.wardId));
  const products = new Map((await allProducts(db)).map((product) => [product.id, product]));
  return new Map(
    rows.map((row) => {
      const product = products.get(row.productId);
      const unit = product?.units.find((one) => one.id === row.unitId);
      const place = places.get(row.wardId);
      const wardCentre = centres.get(row.wardId);
      // Foreign keys make sure of these.
      if (!product || !unit || !place || !wardCentre) throw new Error('A listing without its product, unit or ward');
      const variety = product.varieties.find((one) => one.id === row.varietyId) ?? null;
      return [row.id, { ...row, names: { product, variety, unit }, place, wardCentre, record: records.get(row.farmerId) ?? NO_RECORD, photoIds: photos.get(row.id) ?? [] }];
    }),
  );
}

export const pointOf = ({ latitude, longitude }: Point): SQL =>
  sql`ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography`;

export async function centreOf(db: Db, wardId: number): Promise<Point> {
  const centre = await wardCentre(db, wardId);
  if (!centre) throw new Refusal(400, 'invalid_input', ['wardId']);
  return centre;
}

type ListingFrom = PublicListing & { distanceKm: number; tooFar: boolean };
/** Listings as someone sees them who wants the produce in this ward. */
export async function listingsFor(db: Db, ids: string[], wardId: number): Promise<Map<string, ListingFrom>> {
  const here = pointOf(await centreOf(db, wardId));
  const shown = await readShown(db, ids);
  const limits = new Map((await allProducts(db)).map((product) => [product.id, product.maxDistanceKm]));
  const rows = await db
    .select({ id: searchable.id, metres: sql<number>`ST_Distance(ward_centre, ${here})` })
    .from(searchable)
    .where(inArray(searchable.id, ids));
  return new Map(
    rows.flatMap(({ id, metres }) => {
      const listing = shown.get(id);
      if (!listing) return [];
      const limit = limits.get(listing.productId) ?? null;
      return [[id, { ...listing, distanceKm: Math.round(metres / 1000), tooFar: limit !== null && metres > limit * 1000 }]];
    }),
  );
}

/** One listing, for someone who may have said where the produce should go. */
export async function listingPage(db: Db, id: string, wardId: number | undefined): Promise<ListingPage> {
  const listing = (wardId === undefined ? await readShown(db, [id]) : await listingsFor(db, [id], wardId)).get(id);
  if (!listing) throw new Refusal(404, 'not_found');
  return { distanceKm: null, tooFar: false, ...listing };
}

export async function shownPhoto(db: Db, store: PhotoStore, listingId: string, id: string): Promise<Buffer> {
  if (!(await db.$count(searchable, eq(searchable.id, listingId)))) throw new Refusal(404, 'not_found');
  return readPhoto(db, store, listingId, id);
}
