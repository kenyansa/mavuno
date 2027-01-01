import { addDays, todayInKenya, type Booking, type Order } from '@mavuno/shared';
import { beforeAll, expect, test, vi } from 'vitest';
import { Browser, newPhone, receiveSms, testApp, testKeys } from '../../../test/app.ts';
import { testDatabase } from '../../../test/database.ts';
import { addHarvest, WARDS, type Harvest } from '../../../test/harvests.ts';
import { answerLot } from './answer.ts';
import { expireHolds, expireOffers } from './index.ts';

// Some tests sign up many people, which a busy computer needs time for.
vi.setConfig({ testTimeout: 20_000 });
const { db, owner } = await testDatabase();
const app = await testApp({ db });

const maize: Harvest = { product: 'maize-dry', unit: 'sack_90kg', variety: 'White', grams: 90_000, quantity: 50, priceCents: 400_000, wardId: WARDS.tulimani };
const pickup = { day: addDays(todayInKenya(), 8), hour: 9 };
const refused = (status: number, code: string, fields?: string[]) =>
  expect.objectContaining({ status, body: { error: { code, ...(fields ? { fields } : {}) } } }) as unknown;

let buyers = 0;
async function newBuyer() {
  // Each has an address of its own, or they would use up the codes for one.
  const browser = new Browser(app, db, `10.1.0.${(buyers += 1)}`);
  const phone = newPhone();
  await browser.signUp(phone, { name: 'Otieno Mfano', roles: ['buyer'], wardId: WARDS.nairobi, language: 'en' });
  return Object.assign(browser, { phone });
}
const lotOf = (harvest: { id: string }, quantity: number, pricePerUnitCents = maize.priceCents) => ({ listingId: harvest.id, quantity, pricePerUnitCents });
const place = (buyer: Browser, lots: ReturnType<typeof lotOf>[], change = {}) =>
  buyer.call('POST', '/me/orders', { wardId: WARDS.nairobi, pickup, lots, ...change });
async function placed(buyer: Browser, lots: ReturnType<typeof lotOf>[]): Promise<Order> {
  const { status, body } = await place(buyer, lots);
  expect(status).toBe(201);
  return read(buyer, (body as { id: string }).id);
}
const read = async (buyer: Browser, id: string) => (await buyer.call('GET', `/me/orders/${id}`)).body as Order;
const lotIn = (order: Order, harvest: { id: string }) => order.lots.find((lot) => lot.listingId === harvest.id)?.id ?? '';
const answer = (order: Order, harvest: { id: string; farmerId: string }, accept = true) =>
  answerLot(db, testKeys, harvest.farmerId, lotIn(order, harvest), accept);
async function stock(harvest: { id: string }) {
  const { rows } = await owner.query<{ held: number; booked: number }>(
    'SELECT quantity_held AS held, quantity_booked AS booked FROM listings WHERE id = $1', [harvest.id]);
  return rows[0];
}

let buyer: Awaited<ReturnType<typeof newBuyer>>;
beforeAll(async () => {
  buyer = await newBuyer();
});

test('two farmers accept, and the buyer knows what to pay and by when', async () => {
  const [near, far] = [await addHarvest(owner, maize), await addHarvest(owner, { ...maize, wardId: WARDS.mbooni })];
  const order = await placed(buyer, [lotOf(near, 6), lotOf(far, 2)]);
  expect(order).toMatchObject({ stage: 'waiting', paymentDueAt: null, depositCents: 320_000, feeCents: 96_000 });
  expect(order.reference).toMatch(/^MV-[2-9A-Z]{5}$/);
  // Asking holds nothing. Accepting does.
  expect(await stock(near)).toEqual({ held: 0, booked: 0 });
  await answer(order, near);
  expect(await stock(near)).toEqual({ held: 6, booked: 0 });
  expect(await read(buyer, order.id)).toMatchObject({ stage: 'waiting', paymentDueAt: null });
  await receiveSms(db);
  await answer(order, far);

  const ready = await read(buyer, order.id);
  expect(ready.stage).toBe('to_pay');
  const minutes = (Date.parse(ready.paymentDueAt ?? '') - Date.now()) / 60_000;
  expect(minutes).toBeGreaterThan(119);
  expect(minutes).toBeLessThanOrEqual(120);
  const sms = (await receiveSms(db)).filter((one) => one.phone === buyer.phone);
  expect(sms.map((one) => one.text)).toEqual([expect.stringContaining('2 of 2 farmers accepted') as unknown]);
  expect(sms[0]?.text).toContain('KES 4,160');

  expect((await buyer.call('POST', `/me/orders/${order.id}/cancel`)).status).toBe(204);
  expect(await stock(near)).toEqual({ held: 0, booked: 0 });
  expect(await read(buyer, order.id)).toMatchObject({ stage: 'ended', depositCents: 0, feeCents: 0 });
});

test('when a farmer says no, the smallest fee stays whole', async () => {
  const cheap = { ...maize, priceCents: 20_000 };
  const [one, two] = [await addHarvest(owner, cheap), await addHarvest(owner, cheap)];
  const order = await placed(buyer, [lotOf(one, 2, 20_000), lotOf(two, 2, 20_000)]);
  expect(order.feeCents).toBe(5000);
  await answer(order, one, false);
  await answer(order, two);
  expect(await read(buyer, order.id)).toMatchObject({ stage: 'to_pay', feeCents: 5000, depositCents: 4000 });
  await buyer.call('POST', `/me/orders/${order.id}/cancel`);
});

test('nobody accepts: the order is over and costs nothing', async () => {
  const harvest = await addHarvest(owner, maize);
  const order = await placed(buyer, [lotOf(harvest, 2)]);
  await receiveSms(db);
  await answer(order, harvest, false);
  expect(await read(buyer, order.id)).toMatchObject({ stage: 'ended', feeCents: 0 });
  expect((await receiveSms(db))[0]?.text).toContain('You have paid nothing');
});

test('neither side is told who the other is before a deposit', async () => {
  const farmer = new Browser(app, db, '10.2.0.1');
  const farmerPhone = newPhone();
  await farmer.signUp(farmerPhone, { name: 'Wanjiru Siri', wardId: WARDS.tulimani });
  const { id: farmerId } = (await farmer.call('GET', '/me')).body as { id: string };
  const harvest = await addHarvest(owner, { ...maize, farmerId });
  const order = await placed(buyer, [lotOf(harvest, 2)]);
  const bookings = (await farmer.call('GET', '/me/bookings')).body as Booking[];
  expect(bookings).toMatchObject([{ reference: order.reference, status: 'offered', quantity: 2 }]);
  expect((await farmer.call('POST', `/me/bookings/${lotIn(order, harvest)}/answer`, { accept: true })).status).toBe(204);

  const seenByBuyer = JSON.stringify([await read(buyer, order.id), (await buyer.call('GET', '/me/orders')).body]);
  const seenByFarmer = JSON.stringify((await farmer.call('GET', '/me/bookings')).body);
  const sms = JSON.stringify((await receiveSms(db)).map((one) => one.text));
  for (const text of [seenByBuyer, sms]) {
    expect(text).not.toContain('Wanjiru Siri');
    expect(text).not.toContain(farmerPhone.slice(4));
    expect(text).not.toContain('latitude');
  }
  for (const text of [seenByFarmer, sms]) {
    expect(text).not.toContain('Otieno');
    expect(text).not.toContain(buyer.phone.slice(4));
  }
  await buyer.call('POST', `/me/orders/${order.id}/cancel`);
});

test("nobody can see, answer or cancel what is someone else's", async () => {
  const harvest = await addHarvest(owner, maize);
  const order = await placed(buyer, [lotOf(harvest, 2)]);
  const other = await newBuyer();
  expect(await other.call('GET', `/me/orders/${order.id}`)).toEqual(refused(404, 'not_found'));
  expect(await other.call('POST', `/me/orders/${order.id}/cancel`)).toEqual(refused(404, 'not_found'));
  expect(await other.call('POST', `/me/bookings/${lotIn(order, harvest)}/answer`, { accept: true })).toEqual(refused(403, 'not_allowed'));
  const stranger = await addHarvest(owner, maize);
  await expect(answerLot(db, testKeys, stranger.farmerId, lotIn(order, harvest), true)).rejects.toThrow('not_found');
  await answer(order, harvest, false);
});

test('what cannot be ordered', async () => {
  const harvest = await addHarvest(owner, maize);
  const green = await addHarvest(owner, { product: 'maize-green', unit: 'sack', wardId: WARDS.busia, quantity: 50, priceCents: maize.priceCents, grams: 60_000 });
  expect(await place(buyer, [lotOf(harvest, 1, 390_000)])).toEqual(refused(409, 'price_changed'));
  expect(await place(buyer, [lotOf(harvest, 41)])).toEqual(refused(409, 'not_enough_left'));
  expect(await place(buyer, [lotOf(green, 1)])).toEqual(refused(409, 'too_far'));
  for (const day of [addDays(todayInKenya(), 4), addDays(todayInKenya(), 21)]) {
    expect(await place(buyer, [lotOf(harvest, 1)], { pickup: { day, hour: 9 } })).toEqual(refused(400, 'pickup_wrong', ['pickup']));
  }
  const ready = await addHarvest(owner, { ...maize, confirmed: true, from: -1 });
  expect(await place(buyer, [lotOf(ready, 1)], { pickup: { day: todayInKenya(), hour: 6 } })).toEqual(refused(400, 'pickup_wrong', ['pickup']));
  const hidden = await addHarvest(owner, { ...maize, status: 'withdrawn' });
  expect(await place(buyer, [lotOf(hidden, 1)])).toEqual(refused(404, 'not_found'));
});

test('rule G3: nobody buys from themselves, or from whoever is paid on their number', async () => {
  const { id: buyerId } = (await buyer.call('GET', '/me')).body as { id: string };
  const own = await addHarvest(owner, { ...maize, farmerId: buyerId });
  expect(await place(buyer, [lotOf(own, 1)])).toEqual(refused(409, 'own_harvest'));
  const friend = await addHarvest(owner, maize);
  await owner.query('UPDATE users SET payout_phone = $1 WHERE id = $2', [buyer.phone, friend.farmerId]);
  expect(await place(buyer, [lotOf(friend, 1)])).toEqual(refused(409, 'own_harvest'));
});

test('rules B1 and B6: only so many unpaid orders, and only so much at once', async () => {
  const eager = await newBuyer();
  const harvest = await addHarvest(owner, maize);
  // KES 52,000. A new buyer may have 50,000 in open orders.
  expect(await place(eager, [lotOf(harvest, 13)])).toEqual(refused(409, 'order_too_large'));
  // All at once, because a limit that only holds one by one is no limit.
  const results = await Promise.all([1, 2, 3, 4, 5].map(() => place(eager, [lotOf(harvest, 1)])));
  expect(results.map((one) => one.status).toSorted()).toEqual([201, 201, 201, 409, 409]);
  expect(results.find((one) => one.status === 409)).toEqual(refused(409, 'too_many_unpaid'));
});

test('rule B6: a better trust level allows larger orders', async () => {
  const harvest = await addHarvest(owner, { ...maize, quantity: 1000 });
  // At KES 4,000 a sack: 50,000, then 300,000, then 1,000,000.
  for (const [level, most] of [['new', 12], ['verified', 75], ['trusted', 250]] as const) {
    const someone = await newBuyer();
    await owner.query('UPDATE users SET trust_level = $1 WHERE phone = $2', [level, someone.phone]);
    expect(await place(someone, [lotOf(harvest, most + 1)]), level).toEqual(refused(409, 'order_too_large'));
    expect((await place(someone, [lotOf(harvest, most)])).status, level).toBe(201);
    // What is still open counts too.
    if (level !== 'new') expect(await place(someone, [lotOf(harvest, 1)]), level).toEqual(refused(409, 'order_too_large'));
  }
});

test('50 buyers want the last 10 sacks at the same moment: 10 get one', async () => {
  const harvest = await addHarvest(owner, { ...maize, quantity: 10, confirmed: true });
  // Straight into the database: signing up 50 people is not what this is about.
  const { rows } = await owner.query<{ id: string }>(
    `INSERT INTO users (name, phone, ward_id, language, rules_version, rules_accepted_at)
     SELECT 'Mnunuzi', '+2541110' || lpad(n::text, 5, '0'), 1, 'sw', 'test', now() FROM generate_series(1, 50) n RETURNING id`);
  const lots = await Promise.all(rows.map(async ({ id }) => {
    const order = await owner.query<{ id: string }>(
      `INSERT INTO orders (reference, buyer_id, fee_rate_bps, fee_minimum_cents, deposit_rate_bps)
       VALUES ('MV-' || translate(upper(right($1::uuid::text, 5)), '01', 'XY'), $1::uuid, 300, 5000, 1000) RETURNING id`, [id]);
    const lot = await owner.query<{ id: string }>(
      `INSERT INTO lots (order_id, buyer_id, listing_id, farmer_id, quantity, unit_grams, price_per_unit_cents, deposit_cents, fee_cents, pickup_at, respond_by)
       VALUES ($1, $2, $3, $4, 1, 90000, 400000, 40000, 12000, now() + interval '8 days', now() + interval '1 hour') RETURNING id`,
      [order.rows[0]?.id, id, harvest.id, harvest.farmerId]);
    return lot.rows[0]?.id ?? '';
  }));
  const answers = await Promise.allSettled(lots.map((id) => answerLot(db, testKeys, harvest.farmerId, id, true)));
  expect(answers.filter((one) => one.status === 'fulfilled')).toHaveLength(10);
  for (const one of answers) if (one.status === 'rejected') expect(String(one.reason)).toContain('not_enough_left');
  expect(await stock(harvest)).toEqual({ held: 10, booked: 0 });
  const { rows: held } = await owner.query<{ sum: string }>(`SELECT sum(quantity) FROM lots WHERE listing_id = $1 AND status = 'accepted'`, [harvest.id]);
  expect(held[0]?.sum).toBe('10');
});

test('a farmer who does not answer in time has not accepted', async () => {
  const [slow, quick] = [await addHarvest(owner, maize), await addHarvest(owner, maize)];
  const order = await placed(buyer, [lotOf(slow, 2), lotOf(quick, 2)]);
  await answer(order, quick);
  await owner.query(`UPDATE lots SET respond_by = now() WHERE id = $1`, [lotIn(order, slow)]);
  await expect(answer(order, slow)).rejects.toThrow('lot_changed');
  await Promise.all([expireOffers(db, testKeys), expireOffers(db, testKeys)]);
  const after = await read(buyer, order.id);
  expect(after.stage).toBe('to_pay');
  expect(after.lots.map((lot) => lot.status).toSorted()).toEqual(['accepted', 'expired']);

  // And a buyer who does not pay in time holds nothing.
  await owner.query('UPDATE orders SET payment_due_at = now() WHERE id = $1', [order.id]);
  await receiveSms(db);
  await Promise.all([expireHolds(db, testKeys), expireHolds(db, testKeys)]);
  expect(await stock(quick)).toEqual({ held: 0, booked: 0 });
  expect((await read(buyer, order.id)).stage).toBe('ended');
  expect(await receiveSms(db)).toHaveLength(2);
});

test('a lot is answered once, and each step is written down', async () => {
  const harvest = await addHarvest(owner, maize);
  const order = await placed(buyer, [lotOf(harvest, 3)]);
  const answers = await Promise.allSettled([1, 2, 3].map(() => answer(order, harvest)));
  expect(answers.filter((one) => one.status === 'fulfilled')).toHaveLength(1);
  expect(await stock(harvest)).toEqual({ held: 3, booked: 0 });
  await expect(answer(order, harvest, false)).rejects.toThrow('lot_changed');
  await buyer.call('POST', `/me/orders/${order.id}/cancel`);
  expect(await buyer.call('POST', `/me/orders/${order.id}/cancel`)).toEqual(refused(409, 'lot_changed'));
  const { rows } = await owner.query<{ to_status: string }>(
    `SELECT to_status FROM audit_log WHERE entity_type = 'lot' AND entity_id = $1 ORDER BY id`, [lotIn(order, harvest)]);
  expect(rows.map((row) => row.to_status)).toEqual(['offered', 'accepted', 'cancelled']);
});

test('a farmer cannot move or withdraw a harvest away from a promised pickup', async () => {
  const farmer = new Browser(app, db, '10.2.0.2');
  await farmer.signUp(newPhone(), { wardId: WARDS.tulimani });
  const { id: farmerId } = (await farmer.call('GET', '/me')).body as { id: string };
  const harvest = await addHarvest(owner, { ...maize, farmerId, from: 2 });
  const order = await placed(buyer, [lotOf(harvest, 2)]);
  const day = (days: number) => addDays(todayInKenya(), days);
  const confirm = (from: number, last: number) =>
    farmer.call('POST', `/me/listings/${harvest.id}/confirm`, { quantity: 50, harvestFrom: day(from), harvestTo: day(from), lastPickupDate: day(last) });
  expect(await farmer.call('POST', `/me/listings/${harvest.id}/withdraw`)).toEqual(refused(409, 'quantity_promised'));
  expect(await confirm(2, 7)).toEqual(refused(409, 'pickup_promised', ['lastPickupDate']));
  expect(await confirm(9, 12)).toEqual(refused(409, 'pickup_promised', ['harvestFrom']));
  expect((await confirm(3, 8)).status).toBe(204);
  await answer(order, harvest, false);
  expect((await farmer.call('POST', `/me/listings/${harvest.id}/withdraw`)).status).toBe(204);
});
