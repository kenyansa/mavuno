import { answersRequest, highestPrice, inUnitOf, type AcceptOffers, type MakeOffer } from '@mavuno/shared';
import { and, eq, inArray } from 'drizzle-orm';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { brokenConstraint, Refusal } from '../../lib/errors.ts';
import { mayBegin, sharesPhone, tell } from '../accounts/index.ts';
import { audit } from '../audit/index.ts';
import { describeListings, myListing } from '../listings/index.ts';
import { listingPage } from '../matching/index.ts';
import { orderOffered } from '../orders/index.ts';
import { lockRequest, moveOffers, moveRequest, refuseOthers } from './post.ts';
import { describe } from './read.ts';
import { nearFarmers, offers, requests } from './tables.ts';

/** A farmer offers part of a harvest. Nothing is held yet: that begins when the buyer accepts. */
export async function makeOffer(db: Db, keys: Keys, farmerId: string, requestId: string, input: MakeOffer): Promise<string> {
  return db
    .transaction(async (tx) => {
      await mayBegin(tx, farmerId);
      // Shared: many farmers may offer at once, but none while the buyer is closing the request.
      const [request] = await tx.select().from(requests).where(eq(requests.id, requestId)).for('share');
      if (!request || request.buyerId === farmerId) throw new Refusal(404, 'not_found');
      const mayAnswer = and(eq(nearFarmers.farmerId, farmerId), eq(nearFarmers.requestId, requestId));
      if (request.status !== 'open' || !(await tx.$count(nearFarmers, mayAnswer))) throw new Refusal(409, 'request_ended');
      if (await sharesPhone(tx, farmerId, [request.buyerId])) throw new Refusal(409, 'own_harvest');

      const [asked] = await describe(tx, [request]);
      const own = await myListing(tx, farmerId, input.listingId);
      const listing = await listingPage(tx, input.listingId, request.wardId);
      if (listing.tooFar) throw new Refusal(409, 'too_far');
      if (!asked || !answersRequest(own, asked)) throw new Refusal(409, 'harvest_does_not_fit');
      if (listing.quantityFree < input.quantity) throw new Refusal(409, 'not_enough_left', ['quantity']);
      const most = highestPrice(asked, listing.unitGrams);
      if (most !== null && input.pricePerUnitCents > most) throw new Refusal(409, 'price_too_high', ['pricePerUnitCents']);

      const [offer] = await tx.insert(offers).values({ ...input, requestId, farmerId }).returning();
      if (!offer) throw new Error('The offer was not saved');
      await audit(tx, { actorId: farmerId, action: 'offer.made', entityType: 'offer', entityId: offer.id, toStatus: 'pending' });
      const { nameEn, nameSw } = listing.names.product;
      const { quantity, pricePerUnitCents } = offer;
      await tell(tx, keys, request.buyerId, 'offer_made', offer.id, { quantity, nameEn, nameSw, pricePerUnitCents }, null);
      return offer.id;
    })
    .catch((error: unknown) => {
      if (brokenConstraint(error) === 'offers_one_pending_idx') throw new Refusal(409, 'already_offered');
      throw error;
    });
}

export async function withdrawOffer(db: Db, farmerId: string, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    if (!(await tx.$count(offers, and(eq(offers.id, id), eq(offers.farmerId, farmerId))))) throw new Refusal(404, 'not_found');
    if (!(await moveOffers(tx, [id], farmerId, 'withdrawn')).length) throw new Refusal(409, 'offer_ended');
  });
}

/**
 * The buyer takes one or more offers, which become an order that only has to be paid. The farmers have
 * said yes already. Gives the ID of the order.
 */
export async function acceptOffers(db: Db, keys: Keys, buyerId: string, requestId: string, input: AcceptOffers): Promise<string> {
  return db.transaction(async (tx) => {
    const request = await lockRequest(tx, buyerId, requestId);
    if (request.status !== 'open') throw new Refusal(409, 'request_ended');
    const chosen = await tx.select({ id: offers.id }).from(offers).where(and(eq(offers.requestId, requestId), inArray(offers.id, input.offerIds)));
    const accepted = await moveOffers(tx, chosen.map((one) => one.id), buyerId, 'accepted');
    if (accepted.length !== input.offerIds.length) throw new Refusal(409, 'offer_ended');

    const orderId = await orderOffered(tx, keys, buyerId, {
      requestId,
      wardId: request.wardId,
      pickup: input.pickup,
      lots: accepted.map(({ id, listingId, quantity, pricePerUnitCents }) => ({ offerId: id, listingId, quantity, pricePerUnitCents })),
    });

    // Once there is enough, the others are free to sell elsewhere. If not, the request stays open for more.
    const [asked] = await describe(tx, [request]);
    const all = await tx.select().from(offers).where(and(eq(offers.requestId, requestId), eq(offers.status, 'accepted')));
    const sold = await describeListings(tx, all.map((one) => one.listingId));
    const covered = all.reduce((sum, one) => sum + inUnitOf(asked ?? { unitGrams: null }, one.quantity, sold.get(one.listingId)?.unitGrams ?? 0), 0);
    if (covered >= request.quantity) {
      await moveRequest(tx, requestId, buyerId, 'fulfilled');
      await refuseOthers(tx, keys, request, buyerId, 'declined');
    }
    return orderId;
  });
}
