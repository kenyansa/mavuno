import { dayInKenya, todayInKenya, type MyListing } from '@mavuno/shared';
import { confirmHarvest, myListings, withdrawListing } from '../listings/index.ts';
import { promisedPickups } from '../orders/index.ts';
import { readCount, readDay } from './read-input.ts';
import { inWords, type Step, type Visit } from './screens.ts';

const openListings = async ({ db, farmer }: Visit): Promise<MyListing[]> =>
  (await myListings(db, farmer.id)).filter((one) => one.status === 'active');
const chosen = async (visit: Visit) => (await openListings(visit)).find((one) => one.id === visit.answers.listingId);

export const listingSteps: Record<string, Step> = {
  listings: async (visit) => {
    const { farmer, t } = visit;
    const listings = await openListings(visit);
    if (!listings.length) return { end: t.noListings };
    return {
      title: t.whichListing,
      choices: listings.map((one) => ({
        text: `${one.quantityEstimated} x ${visit.name(one.names.product)}, ${dayInKenya(one.harvestFrom, farmer.language)}`,
        pick: () => ({ step: 'listing', answers: { listingId: one.id } }),
      })),
    };
  },
  listing: async (visit) => {
    const { farmer, t, answers } = visit;
    const listing = await chosen(visit);
    if (!listing) return { end: t.errors.listing_not_open };
    const short = (day: string) => dayInKenya(day, farmer.language);
    return {
      title: t.listing(
        inWords(visit, listing.quantityEstimated, listing.names), `${short(listing.harvestFrom)} - ${short(listing.lastPickupDate)}`,
        listing.quantityHeld + listing.quantityBooked, listing.harvestConfirmed,
      ),
      choices: [
        ...(listing.harvestConfirmed ? [] : [
              {
                text: t.confirmItem,
                pick: () =>
                  listing.confirmFrom > todayInKenya() ? { problem: t.notYet(short(listing.confirmFrom)) } : { step: 'listing.quantity', answers },
              },
            ]),
        { text: t.withdrawItem, pick: () => ({ step: 'listing.withdraw', answers }) },
      ],
    };
  },
  // It cannot be undone, and a wrong button is soon pressed.
  'listing.withdraw': async (visit) => {
    const { db, farmer, t } = visit;
    const listing = await chosen(visit);
    if (!listing) return { end: t.errors.listing_not_open };
    return {
      title: t.withdrawReview(inWords(visit, listing.quantityEstimated, listing.names)),
      choices: [
        {
          text: t.withdrawItems[0] ?? '',
          pick: async () => {
            await withdrawListing(db, promisedPickups, farmer.id, listing.id);
            return { end: t.withdrawn };
          },
        },
      ],
    };
  },
  'listing.quantity': async (visit) => {
    const { t, answers } = visit;
    const listing = await chosen(visit);
    if (!listing) return { end: t.errors.listing_not_open };
    return {
      title: t.confirmQuantity(listing.quantityEstimated),
      read: (text) => {
        const quantity = readCount(text);
        return quantity ? { step: 'listing.day', answers: { ...answers, quantity } } : { problem: t.wrongNumber };
      },
    };
  },
  'listing.day': async (visit) => {
    const { db, farmer, t, answers } = visit;
    const listing = await chosen(visit);
    if (!listing) return { end: t.errors.listing_not_open };
    return {
      title: t.confirmDay(dayInKenya(listing.harvestFrom, farmer.language)),
      read: async (text) => {
        const harvestFrom = text === '1' ? listing.harvestFrom : readDay(text, todayInKenya());
        if (!harvestFrom) return { problem: t.wrongDay };
        // Later than planned: the other days move along, so that they stay in order.
        const notBefore = (day: string) => (day < harvestFrom ? harvestFrom : day);
        await confirmHarvest(db, promisedPickups, farmer.id, listing.id, {
          quantity: answers.quantity ?? 0, harvestFrom, harvestTo: notBefore(listing.harvestTo), lastPickupDate: notBefore(listing.lastPickupDate),
        });
        return { end: t.confirmed };
      },
    };
  },
};
