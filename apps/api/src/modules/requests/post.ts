import { addDays, todayInKenya, type SaveRequest } from '@mavuno/shared';
import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { mayBegin, tell } from '../accounts/index.ts';
import { readSettings } from '../admin/index.ts';
import { audit } from '../audit/index.ts';
import { findProduct } from '../catalogue/index.ts';
import { farmersWith } from '../matching/index.ts';
import { describe } from './read.ts';
import { offers, requests, type OfferRow, type RequestRow } from './tables.ts';

/** Says what a buyer needs, and tells the farmers who have it. */
export async function postRequest(db: Db, keys: Keys, buyerId: string, input: SaveRequest): Promise<string> {
  await mayBegin(db, buyerId);
  const product = await findProduct(db, input.productId);
  if (product?.status !== 'active') throw new Refusal(400, 'invalid_input', ['productId']);
  if (input.varietyId !== null && !product.varieties.some((one) => one.id === input.varietyId)) {
    throw new Refusal(400, 'invalid_input', ['varietyId']);
  }
  if (!product.units.some((one) => one.id === input.unitId)) throw new Refusal(400, 'invalid_input', ['unitId']);
  const settings = await readSettings(db, 'open_requests_per_buyer', 'request_farmers_told', 'listing_max_days_ahead');
  const today = todayInKenya();
  if (input.neededBy < today || input.neededBy > addDays(today, settings.listing_max_days_ahead)) {
    throw new Refusal(400, 'invalid_input', ['neededBy']);
  }

  return db.transaction(async (tx) => {
    // One buyer's requests wait for each other, or many at once would all pass the limit.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('requests ' || ${buyerId}::text, 0))`);
    const open = and(eq(requests.buyerId, buyerId), eq(requests.status, 'open'));
    if ((await tx.$count(requests, open)) >= settings.open_requests_per_buyer) throw new Refusal(409, 'too_many_requests');
    // Also refuses a ward that does not exist, with the same words as search.
    const farmers = await farmersWith(
      tx,
      {
        productId: input.productId, wardId: input.wardId, quantity: input.quantity, unitId: input.unitId,
        from: input.neededFrom < today ? today : input.neededFrom, to: input.neededBy,
        ...(input.varietyId === null ? {} : { varietyId: input.varietyId }),
      },
      buyerId,
      settings.request_farmers_told,
    );
    const [request] = await tx.insert(requests).values({ ...input, buyerId }).returning();
    if (!request) throw new Error('The request was not saved');
    await audit(tx, { actorId: buyerId, action: 'request.posted', entityType: 'request', entityId: request.id, toStatus: 'open' });
    const asked = await inWords(tx, request);
    for (const farmerId of farmers) {
      await tell(tx, keys, farmerId, 'request_posted', `${request.id}:${farmerId}`, asked, null);
    }
    return request.id;
  });
}

/** What was asked for, as an SMS says it. */
export async function inWords(tx: Db, request: RequestRow) {
  const [asked] = await describe(tx, [request]);
  if (!asked) throw new Error('A request without words');
  const { quantity, neededBy, place, names } = asked;
  return { quantity, nameEn: names.product.nameEn, nameSw: names.product.nameSw, county: place.county, neededBy };
}

/** Keeps everyone else from changing a request, or answering it, until this transaction ends. */
export async function lockRequest(tx: Db, buyerId: string, id: string): Promise<RequestRow> {
  const [request] = await tx.select().from(requests).where(and(eq(requests.id, id), eq(requests.buyerId, buyerId))).for('update');
  if (!request) throw new Refusal(404, 'not_found');
  return request;
}

export async function moveRequest(tx: Db, id: string, actorId: string | null, to: RequestRow['status']): Promise<void> {
  const { rowCount } = await tx.update(requests).set({ status: to }).where(and(eq(requests.id, id), eq(requests.status, 'open')));
  if (!rowCount) throw new Refusal(409, 'request_ended');
  await audit(tx, { actorId, action: 'request.status_changed', entityType: 'request', entityId: id, fromStatus: 'open', toStatus: to });
}

/** Moves offers that wait for an answer, and gives those that were really moved. */
export async function moveOffers(tx: Db, ids: string[], actorId: string | null, to: OfferRow['status']): Promise<OfferRow[]> {
  const moved = await tx.update(offers).set({ status: to }).where(and(inArray(offers.id, ids), eq(offers.status, 'pending'))).returning();
  for (const { id } of moved) {
    await audit(tx, { actorId, action: 'offer.status_changed', entityType: 'offer', entityId: id, fromStatus: 'pending', toStatus: to });
  }
  return moved;
}

/** Answers "no" to whoever is still waiting, so that they can sell to someone else. */
export async function refuseOthers(tx: Db, keys: Keys, request: RequestRow, actorId: string | null, to: 'declined' | 'expired'): Promise<void> {
  const waiting = await tx.select({ id: offers.id }).from(offers).where(and(eq(offers.requestId, request.id), eq(offers.status, 'pending')));
  const asked = await inWords(tx, request);
  for (const offer of await moveOffers(tx, waiting.map((one) => one.id), actorId, to)) {
    await tell(tx, keys, offer.farmerId, 'offer_refused', offer.id, asked, null);
  }
}

export async function withdrawRequest(db: Db, keys: Keys, buyerId: string, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const request = await lockRequest(tx, buyerId, id);
    await moveRequest(tx, id, buyerId, 'withdrawn');
    await refuseOthers(tx, keys, request, buyerId, 'declined');
  });
}

/** Ends the requests whose last day is over. Gives how many. Safe to repeat. */
export async function expireRequests(db: Db, keys: Keys): Promise<number> {
  const isOver = and(eq(requests.status, 'open'), lt(requests.neededBy, todayInKenya()));
  const due = await db.select({ id: requests.id }).from(requests).where(isOver);
  let ended = 0;
  for (const { id } of due) {
    ended += await db.transaction(async (tx) => {
      const [request] = await tx.select().from(requests).where(and(eq(requests.id, id), isOver)).for('update');
      if (!request) return 0;
      await moveRequest(tx, id, null, 'expired');
      await refuseOthers(tx, keys, request, null, 'expired');
      return 1;
    });
  }
  return ended;
}
