import { brokenBy, type ListingPage, type MyRatings } from '@mavuno/shared';
import { expect, test, vi } from 'vitest';
import { signedInStaff, testApp, type Browser } from '../../../test/app.ts';
import { testDatabase } from '../../../test/database.ts';
import { trading } from '../../../test/trade.ts';

vi.setConfig({ testTimeout: 30_000 });
const database = await testDatabase();
const { db, owner } = database;
const app = await testApp({ db });
const { book, person } = trading(app, database);
const refused = (status: number, code: string) => expect.objectContaining({ status, body: { error: expect.objectContaining({ code }) as unknown } }) as unknown;
const done = expect.objectContaining({ status: 204 }) as unknown;
const rate = (who: Browser, lotId: string, score: number, comment = '') => who.call('POST', `/me/lots/${lotId}/rating`, { score, comment });
const ratingsOf = async (who: Browser) => (await who.call('GET', '/me/ratings')).body as MyRatings;

test('a rating stays hidden until both have rated (so nobody rates in revenge)', async () => {
  const { farmer, buyer, lotId, lot, booking, handOver, harvest } = await book();
  expect(await rate(buyer, lotId, 5)).toEqual(refused(409, 'rating_closed'));
  expect((await lot()).rateUntil).toBeNull();
  await handOver();
  expect((await lot()).rateUntil).toEqual(expect.any(String));
  expect(await rate(buyer, lotId, 2, 'The sacks were wet')).toEqual(done);
  expect((await lot()).rateUntil).toBeNull();
  expect((await booking())?.rateUntil).toEqual(expect.any(String));

  const seen = async () => ((await buyer.call('GET', `/listings/${harvest.id}`)).body as ListingPage).record;
  expect((await ratingsOf(farmer)).ratings).toEqual([]);
  expect(await seen()).toEqual({ kept: 1, broken: 0, ratings: 0, average: null });

  expect(await rate(farmer, lotId, 5)).toEqual(done);
  expect(await ratingsOf(farmer)).toMatchObject({ record: { ratings: 1, average: 2 }, ratings: [{ score: 2, comment: 'The sacks were wet' }] });
  expect(await ratingsOf(buyer)).toMatchObject({ record: { ratings: 1, average: 5 }, ratings: [{ score: 5, comment: null }] });
  // Everyone sees the numbers, and only the farmer the words.
  expect(await seen()).toEqual({ kept: 1, broken: 0, ratings: 1, average: 2 });
});

test('or until the days to rate are over, and then nobody can answer it', async () => {
  const { farmer, buyer, lotId, handOver } = await book();
  await handOver();
  await rate(buyer, lotId, 1);
  await owner.query(`UPDATE lots SET ended_at = now() - interval '7 days' WHERE id = $1`, [lotId]);
  expect((await ratingsOf(farmer)).ratings).toMatchObject([{ score: 1 }]);
  expect(await rate(farmer, lotId, 1)).toEqual(refused(409, 'rating_closed'));
});

test('once each, by the two sides only, and without contacts (rules G2 and G4)', async () => {
  const { buyer, farmer, lotId, handOver } = await book();
  await handOver();
  const tries = await Promise.all([1, 2, 3].map(() => rate(buyer, lotId, 4)));
  expect(tries.map((one) => one.status).toSorted()).toEqual([204, 409, 409]);
  expect(tries).toContainEqual(refused(409, 'already_rated'));
  expect(await rate(await person('buyer'), lotId, 1)).toEqual(refused(404, 'not_found'));
  expect(await rate(farmer, lotId, 4, 'Call me on 0712 345 678')).toEqual(refused(400, 'contact_details'));
  expect(await rate(farmer, lotId, 6)).toEqual(refused(400, 'invalid_input'));
  expect(await rate(await signedInStaff(app, db, 'support'), lotId, 1)).toEqual(refused(403, 'not_allowed'));

  // Also if the code had a mistake.
  const other = await person('farmer');
  const add = (rater: string, rated: string) =>
    owner.query(`INSERT INTO ratings (lot_id, buyer_id, farmer_id, rater_id, rated_id, score) VALUES ($1, $2, $3, $4, $5, 5)`, [lotId, buyer.id, farmer.id, rater, rated]);
  await expect(add(other.id, farmer.id)).rejects.toMatchObject({ constraint: 'ratings_between_the_sides' });
  await expect(add(farmer.id, farmer.id)).rejects.toMatchObject({ constraint: 'ratings_between_the_sides' });
  await expect(db.execute('UPDATE ratings SET score = 5')).rejects.toMatchObject({ cause: { code: '42501' } });
});

test('reliability: what someone broke counts against them, and bad luck reported early does not', async () => {
  const farmer = await person('farmer');
  const buyer = await person('buyer');
  const records = async () => ({ farmer: (await ratingsOf(farmer)).record, buyer: (await ratingsOf(buyer)).record });
  const cancel = async (reason: string, hours: number) => {
    const { lotId, pickupIn } = await book({ farmer, buyer });
    await pickupIn(hours);
    expect(await farmer.call('POST', `/me/bookings/${lotId}/cancel`, { reason })).toEqual(done);
  };
  await cancel('flood', 72);
  expect(await records()).toMatchObject({ farmer: { kept: 0, broken: 0 }, buyer: { kept: 0, broken: 0 } });
  await cancel('flood', 12);
  await cancel('other', 72);
  expect(await records()).toMatchObject({ farmer: { kept: 0, broken: 2 }, buyer: { kept: 0, broken: 0 } });

  const leave = async (hours: number, refund: boolean) => {
    const { lotId, orderId, pickupIn } = await book({ farmer, buyer });
    await pickupIn(hours);
    expect(await buyer.call('POST', `/me/orders/${orderId}/lots/${lotId}/cancel`, { refund })).toEqual(done);
  };
  await leave(72, true);
  await leave(12, false);
  expect(await records()).toMatchObject({ farmer: { kept: 0, broken: 2 }, buyer: { kept: 0, broken: 1 } });
  await (await book({ farmer, buyer })).handOver();
  expect(await records()).toMatchObject({ farmer: { kept: 1, broken: 2 }, buyer: { kept: 1, broken: 1 } });
});

test('a dispute counts against whoever caused it', () => {
  expect(brokenBy('not_there', 'refunded')).toBe('farmer');
  expect(brokenBy('no_show', 'completed')).toBe('buyer');
  expect(brokenBy('unsafe', 'split')).toBe('both');
  // The buyer complained and was wrong, which is no broken agreement.
  expect(brokenBy('not_as_described', 'completed')).toBeNull();
  expect(brokenBy('no_answer', 'refunded')).toBeNull();
});
