import {
  answersRequest, dayInKenya, formatCents, highestPrice, isWaitingToBeConfirmed, todayInKenya, type MyListing, type NearbyRequest,
} from '@mavuno/shared';
import { myListings } from '../listings/index.ts';
import { makeOffer, requestsNear } from '../requests/index.ts';
import { readCount, readPrice } from './read-input.ts';
import { inWords, type Step, type Visit } from './screens.ts';

const freeIn = (listing: MyListing) => listing.quantityBookable - listing.quantityHeld - listing.quantityBooked;

async function chosen({ db, farmer, answers }: Visit): Promise<NearbyRequest | undefined> {
  return (await requestsNear(db, farmer.id)).find((one) => one.id === answers.requestId);
}
async function suitable({ db, farmer }: Visit, request: NearbyRequest): Promise<MyListing[]> {
  return (await myListings(db, farmer.id)).filter(
    (one) => one.status === 'active' && !isWaitingToBeConfirmed(one, todayInKenya()) && freeIn(one) > 0 && answersRequest(one, request),
  );
}

/** The request and the harvest that were chosen, or null when one of them has gone. */
async function pair(visit: Visit) {
  const request = await chosen(visit);
  const listing = request && (await suitable(visit, request)).find((one) => one.id === visit.answers.listingId);
  return listing ? { request, listing } : null;
}

export const requestSteps: Record<string, Step> = {
  requests: async (visit) => {
    const { db, farmer, t } = visit;
    const requests = await requestsNear(db, farmer.id);
    if (!requests.length) return { end: t.noRequests };
    return {
      title: t.whichRequest,
      choices: requests.map((one) => ({
        text: `${one.quantity} x ${visit.name(one.names.product)}, ${one.place.county}`,
        pick: () => ({ step: 'request', answers: { requestId: one.id } }),
      })),
    };
  },
  request: async (visit) => {
    const { farmer, t, answers } = visit;
    const request = await chosen(visit);
    if (!request) return { end: t.errors.request_ended };
    const { maxPricePerUnitCents: most, place, distanceKm, neededBy } = request;
    return {
      title: t.request(
        inWords(visit, request.quantity, request.names), `${place.county}, ${distanceKm} km`, dayInKenya(neededBy, farmer.language), most === null ? null : formatCents(most),
      ),
      choices: [
        {
          text: t.requestItems[0] ?? '',
          pick: async () => ((await suitable(visit, request)).length ? { step: 'request.harvest', answers } : { end: t.noHarvest }),
        },
      ],
    };
  },
  'request.harvest': async (visit) => {
    const { farmer, t, answers } = visit;
    const request = await chosen(visit);
    if (!request) return { end: t.errors.request_ended };
    return {
      title: t.whichHarvest,
      choices: (await suitable(visit, request)).map((one) => ({
        text: `${freeIn(one)} x ${visit.name(one.names.variety ?? one.names.product)}, ${dayInKenya(one.harvestFrom, farmer.language)}`,
        pick: () => ({ step: 'request.quantity', answers: { ...answers, listingId: one.id } }),
      })),
    };
  },
  'request.quantity': async (visit) => {
    const { t, answers } = visit;
    const found = await pair(visit);
    if (!found) return { end: t.errors.request_ended };
    const free = freeIn(found.listing);
    return {
      title: t.offerQuantity(free, visit.name(found.listing.names.unit).toLowerCase()),
      read: (text) => {
        const quantity = readCount(text);
        if (!quantity) return { problem: t.wrongNumber };
        return quantity <= free ? { step: 'request.price', answers: { ...answers, quantity } } : { problem: t.errors.not_enough_left };
      },
    };
  },
  'request.price': async (visit) => {
    const { t, answers } = visit;
    const found = await pair(visit);
    if (!found) return { end: t.errors.request_ended };
    const most = highestPrice(found.request, found.listing.unitGrams);
    return {
      title: t.offerPrice(formatCents(found.listing.pricePerUnitCents)),
      read: (text) => {
        const priceCents = readPrice(text);
        if (!priceCents) return { problem: t.wrongPrice };
        return most !== null && priceCents > most ? { problem: t.errors.price_too_high } : { step: 'request.review', answers: { ...answers, priceCents } };
      },
    };
  },
  'request.review': async (visit) => {
    const { db, keys, farmer, t, answers } = visit;
    const found = await pair(visit);
    const { quantity, priceCents } = answers;
    if (!found || !quantity || !priceCents) return { end: t.errors.request_ended };
    const { request, listing } = found;
    return {
      title: t.offerReview(inWords(visit, quantity, listing.names), formatCents(priceCents)),
      choices: [
        {
          text: t.offerItems[0] ?? '',
          pick: async () => {
            await makeOffer(db, keys, farmer.id, request.id, { listingId: listing.id, quantity, pricePerUnitCents: priceCents });
            return { end: t.offerSent };
          },
        },
      ],
    };
  },
};
