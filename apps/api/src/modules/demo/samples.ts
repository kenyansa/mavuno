import { addDays, mondayOf, todayInKenya, type Answers } from '@mavuno/shared';
import type { Db } from '../../lib/db.ts';
import { findByPhone } from '../accounts/index.ts';
import { confirmHarvest, myListings, publishNew } from '../listings/index.ts';
import { promisedPickups } from '../orders/index.ts';
import { ownFarms } from '../places/index.ts';
import { addFarmerWithFarm, inCatalogue } from './people.ts';

interface Group {
  product: string;
  unit: string;
  variety: string | null;
  /** One farmer in each. Five are enough for the harvest map. */
  wards: number[];
  /** In how many weeks they harvest. */
  weeks: number;
  quantity: number;
  shillings: number;
  unitGrams?: number;
  answers: Answers;
}

// No Kent mangoes: in the story, only the visitor's own three farmers have those.
const GROUPS: Group[] = [
  { product: 'mangoes', unit: 'kg', variety: 'Apple', wards: [424, 425, 426, 427, 428, 431], weeks: 2, quantity: 900, shillings: 55, answers: { ripeness: 'firm' } }, // Makueni
  { product: 'mangoes', unit: 'kg', variety: 'Ngowe', wards: [55, 59, 63, 67, 71], weeks: 1, quantity: 700, shillings: 45, answers: { ripeness: 'turning' } }, // Kilifi
  { product: 'oranges', unit: 'kg', variety: 'Normal', wards: [418, 420, 421, 422, 423], weeks: 1, quantity: 800, shillings: 50, answers: { ripeness: 'ripe' } }, // Makueni
  { product: 'maize-dry', unit: 'sack_90kg', variety: 'White', wards: [676, 680, 684, 688, 692, 696], weeks: 3, quantity: 60, shillings: 3600, answers: { drying: 'sun' } }, // Trans Nzoia
  { product: 'maize-dry', unit: 'sack_90kg', variety: 'White', wards: [701, 705, 709, 717, 721], weeks: 2, quantity: 80, shillings: 3700, answers: { drying: 'machine' } }, // Uasin Gishu
  { product: 'beans', unit: 'sack_90kg', variety: 'Rosecoco', wards: [255, 259, 279, 283, 287], weeks: 1, quantity: 20, shillings: 9500, answers: { crop_age: 'this_season' } }, // Meru
  { product: 'beans', unit: 'sack_90kg', variety: 'Rosecoco', wards: [826, 830, 834, 842, 850], weeks: 4, quantity: 25, shillings: 9200, answers: { crop_age: 'this_season' } }, // Nakuru
  { product: 'matoke', unit: 'bunch', variety: null, wards: [1301, 1305, 1309, 1313, 1317], weeks: 1, quantity: 90, shillings: 450, unitGrams: 15_000, answers: { bunch_size: 'medium' } }, // Kisii
];

const FIRST = ['Achieng', 'Baraka', 'Chebet', 'Daudi', 'Esther', 'Farida', 'Gitau', 'Halima', 'Juma', 'Kerubo', 'Kiptoo'];

/** The sample farmers have a fixed number each, so that the next run finds them again. */
const phoneOf = (index: number) => `+254198000${String(index + 1).padStart(3, '0')}`;

/** Gives every made-up farmer a harvest that buyers can find. Safe to repeat. */
export async function fillSamples(db: Db): Promise<void> {
  const today = todayInKenya();
  const all = GROUPS.flatMap((group) => group.wards.map((wardId, place) => ({ group, wardId, place })));
  for (const [index, { group, wardId, place }] of all.entries()) {
    const phone = phoneOf(index);
    // A farmer and the harvest together, so that a stop halfway leaves nobody without a farm.
    await db.transaction(async (tx) => {
      const before = (await findByPhone(tx, phone))?.id;
      const id = before ?? (await addFarmerWithFarm(tx, { phone, wardId, language: 'sw', name: `${FIRST[index % FIRST.length] ?? ''} Mfano` })).id;
      const offered = (await myListings(tx, id)).find((one) => one.status === 'active' && !one.isHidden && one.lastPickupDate > addDays(today, 1));
      if (!offered) {
        const [farm] = await ownFarms(tx, id);
        if (!farm) throw new Error('A sample farmer without a farm');
        const from = addDays(mondayOf(today), group.weeks * 7 + place);
        await publishNew(tx, id, {
          ...(await inCatalogue(tx, group.product, group.unit, group.variety)),
          farmId: farm.id, varietyNote: null, unitGrams: group.unitGrams ?? null, answers: group.answers, notes: null,
          // Not all the same, so that there is something to compare.
          quantity: group.quantity + place * Math.ceil(group.quantity / 10),
          pricePerUnitCents: (group.shillings + place * Math.ceil(group.shillings / 50)) * 100,
          harvestFrom: from, harvestTo: addDays(from, 7), lastPickupDate: addDays(from, 21),
        });
      } else if (!offered.harvestConfirmed && offered.confirmFrom <= today) {
        const { harvestFrom, harvestTo, lastPickupDate, quantityEstimated: quantity } = offered;
        await confirmHarvest(tx, promisedPickups, id, offered.id, { quantity, harvestFrom, harvestTo, lastPickupDate });
      }
    });
  }
}
