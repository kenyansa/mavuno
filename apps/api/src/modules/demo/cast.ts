import { randomUUID } from 'node:crypto';
import { addDays, todayInKenya, type Language, type SaveListing } from '@mavuno/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { addStaff, contactOf } from '../accounts/index.ts';
import { readSettings } from '../admin/index.ts';
import { answerDispute, myDispute } from '../disputes/index.ts';
import { confirmHarvest, createListing, publishNew } from '../listings/index.ts';
import { answerLot, bringForward, lotOf, myOrders, payOrder, placeOrder, promisedPickups } from '../orders/index.ts';
import { addBuyer, addFarmerWithFarm, inCatalogue, madeUpPhone } from './people.ts';
import { demoPeople, type Part } from './tables.ts';

/** Nairobi Central, where the buyer wants everything. */
export const MARKET_WARD = 1439;
/** Tulimani, Mbooni and Kithungo/Kitundu: three wards of Makueni that are next to each other. */
const WARDS = { farmer: 411, neighbour: 412, other_neighbour: 413 };

const ANSWER = {
  en: 'I was at a funeral that morning and had no network. I came back at noon, but the buyer had left.',
  sw: 'Asubuhi hiyo nilikuwa mazishini na hakukuwa na mtandao. Nilirudi saa sita mchana, lakini mnunuzi alikuwa ameondoka.',
};

export type Cast = Record<Part, string>;

export async function findCast(db: Db, castId: string): Promise<Cast | null> {
  const rows = await db.select().from(demoPeople).where(eq(demoPeople.castId, castId));
  return rows.length ? (Object.fromEntries(rows.map((row) => [row.part, row.userId])) as Cast) : null;
}

/** The people of one visitor, and how the story begins. */
export async function startCast(db: Db, keys: Keys, language: Language): Promise<string> {
  const { demo_visitors_per_hour: most } = await readSettings(db, 'demo_visitors_per_hour');
  const lately = and(eq(demoPeople.part, 'farmer'), sql`${demoPeople.createdAt} > now() - interval '1 hour'`);
  if ((await db.$count(demoPeople, lately)) >= most) throw new Refusal(429, 'demo_busy');

  const castId = randomUUID();
  await db.transaction(async (tx) => {
    const farmerIn = async (name: string, wardId: number) =>
      addFarmerWithFarm(tx, { name, wardId, language, phone: await madeUpPhone(tx) });
    const wanjiru = await farmerIn('Wanjiru Mfano', WARDS.farmer);
    const mutua = await farmerIn('Mutua Mfano', WARDS.neighbour);
    const mwende = await farmerIn('Mwende Mfano', WARDS.other_neighbour);
    const buyer = await addBuyer(tx, { name: 'Otieno Mfano', wardId: MARKET_WARD, language, phone: await madeUpPhone(tx) });
    const support = await addStaff(tx, {
      name: 'Amina Mfano', role: 'support', wardId: MARKET_WARD, language, phone: await madeUpPhone(tx),
    });
    const people: [Part, string][] = [
      ['farmer', wanjiru.id], ['neighbour', mutua.id], ['other_neighbour', mwende.id], ['buyer', buyer], ['support', support],
    ];
    await tx.insert(demoPeople).values(people.map(([part, userId]) => ({ part, userId, castId })));

    const today = todayInKenya();
    const mangoes = async (farmId: string, quantity: number, shillings: number): Promise<SaveListing> => ({
      ...(await inCatalogue(tx, 'mangoes', 'crate', 'Kent')),
      farmId, quantity, varietyNote: null, unitGrams: 25_000, pricePerUnitCents: shillings * 100,
      harvestFrom: addDays(today, 14), harvestTo: addDays(today, 18), lastPickupDate: addDays(today, 24),
      answers: { ripeness: 'turning' }, notes: null,
    });
    // Before a harvest is confirmed, 80% can be booked: 4, 4 and 3 crates. So 10 crates take all three farmers.
    await createListing(tx, wanjiru.id, await mangoes(wanjiru.farmId, 5, 1500));
    await publishNew(tx, mutua.id, await mangoes(mutua.farmId, 5, 1550));
    await publishNew(tx, mwende.id, await mangoes(mwende.farmId, 4, 1600));
    await orderOranges(tx, keys, mutua, buyer);
  });
  return castId;
}

/** The second order, as far as the payment. The worker takes the money, as it does for everyone. */
async function orderOranges(tx: Db, keys: Keys, farmer: { id: string; farmId: string }, buyerId: string): Promise<void> {
  const today = todayInKenya();
  const dates = { harvestFrom: today, harvestTo: addDays(today, 5), lastPickupDate: addDays(today, 10) };
  const listingId = await publishNew(tx, farmer.id, {
    ...(await inCatalogue(tx, 'oranges', 'crate', 'Normal')), ...dates,
    farmId: farmer.farmId, quantity: 6, varietyNote: null, unitGrams: 30_000, pricePerUnitCents: 120_000, answers: { ripeness: 'ripe' }, notes: null,
  });
  await confirmHarvest(tx, promisedPickups, farmer.id, listingId, { quantity: 6, ...dates });
  const orderId = await placeOrder(tx, keys, buyerId, {
    wardId: MARKET_WARD, pickup: { day: addDays(today, 1), hour: 9 }, lots: [{ listingId, quantity: 4, pricePerUnitCents: 120_000 }],
  });
  const order = (await myOrders(tx, keys, buyerId)).find((one) => one.id === orderId);
  for (const lot of order?.lots ?? []) await answerLot(tx, keys, farmer.id, lot.id, true);
  await payOrder(tx, buyerId, orderId);
}

/** What happened while the visitor was somebody else: the other farmers answer, and the day of the oranges comes. */
export async function goOn(db: Db, keys: Keys, cast: Cast): Promise<void> {
  const orders = await myOrders(db, keys, cast.buyer);
  for (const lot of orders.flatMap((order) => order.lots)) {
    const farmerId = (await lotOf(db, cast.buyer, lot.id))?.farmerId;
    if (!farmerId || farmerId === cast.farmer) continue;
    if (lot.status === 'offered') await answerLot(db, keys, farmerId, lot.id, true).catch(unlessRefused);
  }
  const problem = orders.at(-1)?.lots[0];
  if (problem?.status === 'booked') await bringForward(db, problem.id);
  if (problem?.hasProblem) {
    const { dispute } = await myDispute(db, cast.neighbour, problem.id);
    const language = (await contactOf(db, cast.neighbour))?.language ?? 'en';
    if (dispute?.status === 'waiting_for_answer') await answerDispute(db, cast.neighbour, problem.id, ANSWER[language]).catch(unlessRefused);
  }
}

/** Too late, or sold out in the meantime. Then the farmer simply does not answer. */
function unlessRefused(error: unknown): void {
  if (!(error instanceof Refusal)) throw error;
}
