import { addDays, todayInKenya, type MyListing } from '@mavuno/shared';
import { beforeEach, expect, test, vi } from 'vitest';
import { Browser, newPhone, receiveSms, testApp, testKeys } from '../../../test/app.ts';
import { testDatabase } from '../../../test/database.ts';
import { addHarvest, WARDS, type Harvest } from '../../../test/harvests.ts';
import { remindFarmers } from '../listings/index.ts';
import { warnOfLateHarvests } from './index.ts';

// Each test signs up several people first, which takes a while on a busy computer.
vi.setConfig({ testTimeout: 20_000 });
const { db, owner } = await testDatabase();
const app = await testApp({ db });
const maize: Harvest = { product: 'maize-dry', unit: 'sack_90kg', variety: 'White', grams: 90_000, quantity: 50, priceCents: 400_000, wardId: WARDS.tulimani };
const day = (days: number) => addDays(todayInKenya(), days);

const texts = async () => (await receiveSms(db)).map((one) => one.text);
const remind = async () => [await remindFarmers(db, testKeys), await texts()] as const;
/** As if everything had happened one day earlier. */
const nextDay = () => owner.query(`UPDATE listings SET harvest_from = harvest_from - 1, harvest_to = harvest_to - 1, reminded_on = reminded_on - 1`);

beforeEach(async () => {
  await owner.query(`UPDATE listings SET status = 'withdrawn'`);
  await receiveSms(db);
});

test('a farmer is asked three days before, once more the next day, and then no more', async () => {
  await addHarvest(owner, { ...maize, from: 4 });
  expect(await remind()).toEqual([0, []]);
  await nextDay();
  expect(await remind()).toEqual([1, [expect.stringContaining('50 x')]]);
  // The timer runs every hour.
  expect(await remind()).toEqual([0, []]);
  await nextDay();
  expect((await remind())[0]).toBe(1);
  await nextDay();
  expect(await remind()).toEqual([0, []]);
});

test('timers that run at the same moment ask once', async () => {
  await addHarvest(owner, { ...maize, from: 2 });
  const asked = await Promise.all([1, 2, 3, 4].map(() => remindFarmers(db, testKeys)));
  expect(asked.toSorted()).toEqual([0, 0, 0, 1]);
  expect(await texts()).toHaveLength(1);
});

test('nobody is asked about a harvest that is confirmed, a draft, or already late', async () => {
  await addHarvest(owner, { ...maize, from: 2, confirmed: true });
  await addHarvest(owner, { ...maize, from: 2, status: 'draft' });
  await addHarvest(owner, { ...maize, from: -1 });
  expect(await remind()).toEqual([0, []]);
});

test('a harvest that moves to another day is asked about again', async () => {
  const farmer = new Browser(app, db, '10.3.0.1');
  const phone = newPhone();
  await farmer.signUp(phone, { wardId: WARDS.tulimani });
  const { rows } = await owner.query<{ id: string }>('SELECT id FROM users WHERE phone = $1', [phone]);
  const { id } = await addHarvest(owner, { ...maize, from: 2, farmerId: rows[0]?.id ?? '' });
  expect((await remind())[0]).toBe(1);
  const change = async (values: object) => {
    const listing = (await farmer.call('GET', `/me/listings/${id}`)).body as MyListing;
    const { quantityEstimated: quantity, unitGrams, ...rest } = listing;
    expect((await farmer.call('PUT', `/me/listings/${id}`, { ...rest, quantity, unitGrams, answers: { drying: 'sun' }, ...values })).status).toBe(204);
  };
  await change({ notes: 'Clean' });
  expect((await remind())[0]).toBe(0);
  await change({ harvestFrom: day(3) });
  expect((await remind())[0]).toBe(1);
});

test('no answer: the listing disappears, and whoever has booked is told once', async () => {
  const harvest = await addHarvest(owner, { ...maize, from: 1, lastPickup: 10 });
  const buyer = new Browser(app, db, '10.3.0.2');
  const phone = newPhone();
  await buyer.signUp(phone, { name: 'Otieno Mfano', roles: ['buyer'], wardId: WARDS.nairobi, language: 'en' });
  const order = async () => {
    const { status } = await buyer.call('POST', '/me/orders', {
      wardId: WARDS.nairobi, pickup: { day: day(5), hour: 9 }, lots: [{ listingId: harvest.id, quantity: 5, pricePerUnitCents: maize.priceCents }],
    });
    expect(status).toBe(201);
  };
  await order();
  await owner.query(`UPDATE lots SET status = 'booked', accepted_at = now(), handover_code_hash = '\\x00' WHERE listing_id = $1`, [harvest.id]);
  // Not booked, so there is nobody to warn.
  await order();
  await receiveSms(db);

  // On the day itself there is still time.
  await nextDay();
  expect(await warnOfLateHarvests(db, testKeys)).toBe(0);
  await nextDay();
  expect((await buyer.call('GET', `/listings/${harvest.id}`)).status).toBe(404);
  expect(await warnOfLateHarvests(db, testKeys)).toBe(1);
  const sms = await receiveSms(db);
  expect(sms.filter((one) => one.phone === phone).map((one) => one.text)).toEqual([expect.stringContaining('has not confirmed your 5 x')]);
  expect(sms.filter((one) => one.phone !== phone).map((one) => one.text)).toEqual([expect.stringContaining('hukuthibitisha')]);
  expect(await warnOfLateHarvests(db, testKeys)).toBe(0);
  expect(await texts()).toEqual([]);
});
