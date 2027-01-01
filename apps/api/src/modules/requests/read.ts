import { valueOf, type MyRequest, type NearbyRequest } from '@mavuno/shared';
import { and, asc, desc, eq, inArray, type SQL } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { allProducts } from '../catalogue/index.ts';
import { describeListings, type ListingInOrder } from '../listings/index.ts';
import { listingsFor } from '../matching/index.ts';
import { describeWards } from '../places/index.ts';
import { nearFarmers, offers, requests, type OfferRow, type RequestRow } from './tables.ts';

/** What was asked for, in words. Who asked is left out. */
export async function describe(db: Db, rows: RequestRow[]) {
  const products = new Map((await allProducts(db)).map((product) => [product.id, product]));
  const places = await describeWards(db, rows.map((row) => row.wardId));
  return rows.map((row) => {
    const { id, status, productId, varietyId, unitId, quantity, neededFrom, neededBy, maxPricePerUnitCents, notes } = row;
    const product = products.get(productId);
    const unit = product?.units.find((one) => one.id === unitId);
    const place = places.get(row.wardId);
    // Foreign keys make sure of these.
    if (!product || !unit || !place) throw new Error('A request without its product, unit or ward');
    const variety = product.varieties.find((one) => one.id === varietyId) ?? null;
    return {
      id, status, productId, varietyId, unitId, quantity, neededFrom, neededBy, maxPricePerUnitCents, notes, place,
      names: { product, variety, unit }, unitGrams: unit.grams,
    };
  });
}

function offerIn(offer: OfferRow, listing: ListingInOrder | undefined) {
  if (!listing) throw new Error('An offer without its listing');
  const { id, listingId, status, quantity, pricePerUnitCents } = offer;
  return { id, listingId, status, quantity, pricePerUnitCents, valueCents: valueOf(offer), names: listing.names, varietyNote: listing.varietyNote };
}

async function readMine(db: Db, which: SQL | undefined): Promise<MyRequest[]> {
  const rows = await db.select().from(requests).where(which).orderBy(desc(requests.id)).limit(100);
  const open = rows.filter((row) => row.status === 'open');
  const waiting = await db
    .select()
    .from(offers)
    .where(and(inArray(offers.requestId, open.map((row) => row.id)), eq(offers.status, 'pending')))
    .orderBy(asc(offers.id));
  const sold = await describeListings(db, waiting.map((offer) => offer.listingId));
  const answers = new Map<string, MyRequest['offers']>();
  for (const request of open) {
    const own = waiting.filter((offer) => offer.requestId === request.id);
    // The same rules as search. A harvest that has sold out or was withdrawn since cannot be accepted.
    const listings = await listingsFor(db, own.map((offer) => offer.listingId), request.wardId);
    answers.set(
      request.id,
      own.flatMap((offer) => {
        const listing = listings.get(offer.listingId);
        if (!listing || listing.tooFar || listing.quantityFree < offer.quantity) return [];
        const { unitGrams, place, distanceKm, harvestFrom, lastPickupDate, trustLevel, record } = listing;
        return [{ ...offerIn(offer, sold.get(offer.listingId)), unitGrams, place, distanceKm, harvestFrom, lastPickupDate, trustLevel, record }];
      }),
    );
  }
  return (await describe(db, rows)).map((request) => ({ ...request, offers: answers.get(request.id) ?? [] }));
}

export const myRequests = (db: Db, buyerId: string): Promise<MyRequest[]> => readMine(db, eq(requests.buyerId, buyerId));

export async function myRequest(db: Db, buyerId: string, id: string): Promise<MyRequest> {
  const [request] = await readMine(db, and(eq(requests.id, id), eq(requests.buyerId, buyerId)));
  if (!request) throw new Refusal(404, 'not_found');
  return request;
}

async function readNear(db: Db, farmerId: string, id?: string): Promise<NearbyRequest[]> {
  const rows = await db
    .select({ request: requests, metres: nearFarmers.metres })
    .from(nearFarmers)
    .innerJoin(requests, eq(requests.id, nearFarmers.requestId))
    .where(and(eq(nearFarmers.farmerId, farmerId), ...(id ? [eq(nearFarmers.requestId, id)] : [])))
    // What is needed soonest comes first.
    .orderBy(asc(requests.neededBy), asc(requests.id))
    .limit(100);
  const own = await db
    .select()
    .from(offers)
    .where(and(eq(offers.farmerId, farmerId), eq(offers.status, 'pending'), inArray(offers.requestId, rows.map((row) => row.request.id))))
    .orderBy(asc(offers.id));
  const sold = await describeListings(db, own.map((offer) => offer.listingId));
  const described = await describe(db, rows.map((row) => row.request));
  return described.map((request, index) => ({
    ...request,
    distanceKm: Math.round((rows[index]?.metres ?? 0) / 1000),
    myOffers: own.filter((offer) => offer.requestId === request.id).map((offer) => offerIn(offer, sold.get(offer.listingId))),
  }));
}

export const requestsNear = (db: Db, farmerId: string): Promise<NearbyRequest[]> => readNear(db, farmerId);

export async function requestNear(db: Db, farmerId: string, id: string): Promise<NearbyRequest> {
  const [request] = await readNear(db, farmerId, id);
  if (!request) throw new Refusal(404, 'not_found');
  return request;
}
