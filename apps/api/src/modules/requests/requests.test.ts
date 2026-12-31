import { addDays, saveRequestSchema, todayInKenya, type MyRequest, type NearbyRequest, type Order, type Product } from '@mavuno/shared';
import { beforeAll, expect, test, vi } from 'vitest';
import { Browser, newPhone, receiveSms, testApp, testKeys } from '../../../test/app.ts';
import { testDatabase } from '../../../test/database.ts';
import { addHarvest, WARDS, type Harvest } from '../../../test/harvests.ts';
import { expireHolds } from '../orders/index.ts';
import { expireRequests } from './index.ts';
import { acceptOffers, makeOffer, withdrawOffer } from './offer.ts';
import { postRequest } from './post.ts';
import { myRequest, requestNear, requestsNear } from './read.ts';

// Each test signs up several people first, which takes a while on a busy computer.
vi.setConfig({ testTimeout: 20_000 });
const { db, owner } = await testDatabase();
const app = await testApp({ db });

const maize: Harvest = { product: 'maize-dry', unit: 'sack_90kg', variety: 'White', grams: 90_000, quantity: 50, priceCents: 400_000, wardId: WARDS.tulimani };
const day = (days: number) => addDays(todayInKenya(), days);
const pickup = { day: day(8), hour: 9 };
const refused = (status: number, code: string, fields?: string[]) =>
  expect.objectContaining({ status, body: { error: { code, ...(fields ? { fields } : {}) } } }) as unknown;
const refusal = (code: string) => expect.objectContaining({ code }) as unknown;

let products: Product[];
let buyers = 0;
async function newBuyer() {
  const browser = new Browser(app, db, `10.2.0.${(buyers += 1)}`);
  const phone = newPhone();
  await browser.signUp(phone, { name: 'Otieno Mfano', roles: ['buyer'], wardId: WARDS.nairobi, language: 'en' });
  return Object.assign(browser, { phone });
}
let buyer: Awaited<ReturnType<typeof newBuyer>>;
beforeAll(async () => {
  buyer = await newBuyer();
  products = (await buyer.call('GET', '/products')).body as Product[];
});

function asked(slug: string, unitCode: string, change = {}) {
  const product = products.find((one) => one.slug === slug);
  const unit = product?.units.find((one) => one.code === unitCode);
  return {
    productId: product?.id, varietyId: null, unitId: unit?.id, quantity: 10, wardId: WARDS.nairobi,
    neededFrom: day(5), neededBy: day(12), maxPricePerUnitCents: null, notes: '', ...change,
  };
}
async function posted(who: Browser, change = {}, [slug, unit]: [string, string] = ['maize-dry', 'sack_90kg']): Promise<string> {
  const { status, body } = await who.call('POST', '/me/requests', asked(slug, unit, change));
  expect(status).toBe(201);
  return (body as { id: string }).id;
}
const read = async (who: Browser, id: string) => (await who.call('GET', `/me/requests/${id}`)).body as MyRequest;
const accept = (who: Browser, id: string, offerIds: string[], when = pickup) => who.call('POST', `/me/requests/${id}/accept`, { offerIds, pickup: when });
const offer = (harvest: { id: string; farmerId: string }, id: string, quantity: number, pricePerUnitCents = 390_000) =>
  makeOffer(db, testKeys, harvest.farmerId, id, { listingId: harvest.id, quantity, pricePerUnitCents });
const phoneOf = async (harvest: { farmerId: string }) =>
  (await owner.query<{ phone: string }>('SELECT phone FROM users WHERE id = $1', [harvest.farmerId])).rows[0]?.phone;
const stock = async (harvest: { id: string }) =>
  (await owner.query<{ held: number }>('SELECT quantity_held AS held FROM listings WHERE id = $1', [harvest.id])).rows[0]?.held;

test('a request brings an SMS to the farmers who have it, and two of their offers become one order', async () => {
  const [near, far] = [await addHarvest(owner, maize), await addHarvest(owner, { ...maize, wardId: WARDS.mbooni })];
  const beans = await addHarvest(owner, { product: 'beans', unit: 'sack_90kg', variety: 'Rosecoco', grams: 90_000, quantity: 50, priceCents: 900_000, wardId: WARDS.tulimani });
  await receiveSms(db);
  const id = await posted(buyer, { notes: 'Dry and clean' });
  const told = await receiveSms(db);
  expect(told.map((one) => one.phone).toSorted()).toEqual([await phoneOf(near), await phoneOf(far)].toSorted());
  expect(told[0]?.text).toContain('Nairobi');
  expect(told.map((one) => one.phone)).not.toContain(await phoneOf(beans));

  // Offering holds nothing. Accepting does.
  const first = await offer(near, id, 6);
  const second = await offer(far, id, 4, 380_000);
  expect(await stock(near)).toBe(0);
  const offered = await receiveSms(db);
  expect(offered.map((one) => one.phone)).toEqual([buyer.phone, buyer.phone]);
  expect(offered[0]?.text).toContain('KES 3,900');

  expect((await read(buyer, id)).offers).toMatchObject([
    { id: first, quantity: 6, valueCents: 2_340_000, place: { county: 'Makueni' }, distanceKm: 73 }, { id: second, quantity: 4 },
  ]);
  const { status, body } = await accept(buyer, id, [first, second]);
  expect(status).toBe(201);
  const order = (await buyer.call('GET', `/me/orders/${(body as { id: string }).id}`)).body as Order;
  // 10% of KES 38,600, and 3% of it. The price is the one offered, not the one of the listing.
  expect(order).toMatchObject({ stage: 'to_pay', depositCents: 386_000, feeCents: 115_800 });
  expect(order.lots.map((lot) => lot.contact)).toEqual([null, null]);
  expect(await stock(near)).toBe(6);
  expect(await stock(far)).toBe(4);
  expect((await read(buyer, id)).status).toBe('fulfilled');
  const sms = await receiveSms(db);
  expect(sms.filter((one) => one.phone !== buyer.phone)).toHaveLength(2);
  expect(sms.find((one) => one.phone === buyer.phone)?.text).toContain('2 of 2 farmers accepted');

  // The offers are used up, and the request is over.
  expect(await accept(buyer, id, [first])).toEqual(refused(409, 'request_ended'));
  // Not paid: the farmers have it back.
  await owner.query('UPDATE orders SET payment_due_at = now() WHERE id = $1', [order.id]);
  await expireHolds(db, testKeys);
  expect(await stock(near)).toBe(0);
});

test('a part is accepted: the request stays open until there is enough, and then the others are told', async () => {
  const [a, b, c] = [await addHarvest(owner, maize), await addHarvest(owner, maize), await addHarvest(owner, maize)];
  const who = await newBuyer();
  const id = await posted(who, { quantity: 10 });
  const [first, second, third] = [await offer(a, id, 4), await offer(b, id, 6), await offer(c, id, 10)];
  expect((await accept(who, id, [first])).status).toBe(201);
  expect(await read(who, id)).toMatchObject({ status: 'open', offers: [{ id: second }, { id: third }] });
  await receiveSms(db);
  expect((await accept(who, id, [second])).status).toBe(201);
  expect(await read(who, id)).toMatchObject({ status: 'fulfilled', offers: [] });
  const sms = (await receiveSms(db)).filter((one) => one.text.includes('halikuchukuliwa'));
  expect(sms.map((one) => one.phone)).toEqual([await phoneOf(c)]);
  await expect(offer(c, id, 1)).rejects.toEqual(refusal('request_ended'));
});

test('the same offer accepted many times at once becomes one order', async () => {
  const harvest = await addHarvest(owner, maize);
  const who = await newBuyer();
  const id = await posted(who);
  const one = await offer(harvest, id, 5);
  const answers = await Promise.all(Array.from({ length: 8 }, () => accept(who, id, [one])));
  expect(answers.filter((answer) => answer.status === 201)).toHaveLength(1);
  expect(await stock(harvest)).toBe(5);
});

test('ten buyers accept the last sacks of one harvest at the same moment: nothing is sold twice', async () => {
  const harvest = await addHarvest(owner, { ...maize, quantity: 10, confirmed: true, from: 0 });
  const wanted = saveRequestSchema.parse(asked('maize-dry', 'sack_90kg', { quantity: 4 }));
  const asks = [];
  for (let count = 0; count < 10; count += 1) {
    const { rows } = await owner.query<{ id: string }>(
      `INSERT INTO users (name, phone, ward_id, language, rules_version, rules_accepted_at)
       VALUES ('Mnunuzi Mfano', $1, $2, 'sw', 'test', now()) RETURNING id`, [newPhone(), WARDS.nairobi]);
    const buyerId = rows[0]?.id ?? '';
    const id = await postRequest(db, testKeys, buyerId, wanted);
    asks.push({ buyerId, id, offerIds: [await offer(harvest, id, 4)] });
  }
  const answers = await Promise.allSettled(asks.map(({ buyerId, id, offerIds }) => acceptOffers(db, testKeys, buyerId, id, { offerIds, pickup })));
  expect(answers.filter((answer) => answer.status === 'fulfilled')).toHaveLength(2);
  for (const answer of answers) if (answer.status === 'rejected') expect(answer.reason).toEqual(refusal('not_enough_left'));
  expect(await stock(harvest)).toBe(8);
  // Whoever came too late keeps an open request, without the offer that can no longer be met.
  const late = asks[answers.findIndex((answer) => answer.status === 'rejected')];
  expect(late && (await myRequest(db, late.buyerId, late.id))).toMatchObject({ status: 'open', offers: [] });
});

test('a farmer sees only requests that the produce can travel to, and never who asks', async () => {
  const [near, far] = [await addHarvest(owner, maize), await addHarvest(owner, { ...maize, wardId: WARDS.mandera })];
  const who = await newBuyer();
  // Green maize may go 300 km, dry maize anywhere.
  const green = await posted(who, {}, ['maize-green', 'piece']);
  const dry = await posted(who);
  const idsFor = async (harvest: { farmerId: string }) => (await requestsNear(db, harvest.farmerId)).map((one) => one.id);
  expect(await idsFor(near)).toEqual(expect.arrayContaining([green, dry]));
  expect(await idsFor(far)).toContain(dry);
  expect(await idsFor(far)).not.toContain(green);
  await expect(requestNear(db, far.farmerId, green)).rejects.toEqual(refusal('not_found'));

  const farmer = new Browser(app, db, '10.2.1.1');
  await farmer.signUp(newPhone(), { wardId: WARDS.tulimani });
  // Without a farm there is nothing to measure from.
  expect((await farmer.call('GET', '/requests')).body).toEqual([]);
  await farmer.call('POST', '/me/farms', { name: null, wardId: WARDS.tulimani, pin: null });
  const seen = (await farmer.call('GET', '/requests')).body as NearbyRequest[];
  expect(seen.find((one) => one.id === dry)).toMatchObject({ distanceKm: 73, place: { county: 'Nairobi' }, myOffers: [] });
  expect(JSON.stringify(seen)).not.toMatch(/Otieno|\+254|buyerId/);
  expect(await farmer.call('GET', '/me/requests')).toEqual(refused(403, 'not_allowed'));
  expect(await who.call('GET', '/requests')).toEqual(refused(403, 'not_allowed'));
});

test('what cannot be offered', async () => {
  const who = await newBuyer();
  const id = await posted(who, { maxPricePerUnitCents: 400_000 });
  const harvest = await addHarvest(owner, maize);
  await expect(offer(harvest, id, 41)).rejects.toEqual(refusal('not_enough_left'));
  await expect(offer(harvest, id, 5, 400_001)).rejects.toEqual(refusal('price_too_high'));
  const later = await addHarvest(owner, { ...maize, from: 13, lastPickup: 30 });
  await expect(offer(later, id, 5)).rejects.toEqual(refusal('harvest_does_not_fit'));
  const beans = await addHarvest(owner, { product: 'beans', unit: 'sack_90kg', variety: 'Rosecoco', grams: 90_000, quantity: 50, priceCents: 9_000, wardId: WARDS.tulimani });
  await expect(offer(beans, id, 5)).rejects.toEqual(refusal('harvest_does_not_fit'));
  // Someone else's harvest.
  await expect(offer({ ...harvest, farmerId: later.farmerId }, id, 5)).rejects.toEqual(refusal('not_found'));

  // One at a time from each harvest. After taking it back, another may follow.
  const first = await offer(harvest, id, 5, 400_000);
  await expect(offer(harvest, id, 6)).rejects.toEqual(refusal('already_offered'));
  expect((await requestNear(db, harvest.farmerId, id)).myOffers).toMatchObject([{ id: first, quantity: 5 }]);
  await expect(withdrawOffer(db, later.farmerId, first)).rejects.toEqual(refusal('not_found'));
  await withdrawOffer(db, harvest.farmerId, first);
  await expect(withdrawOffer(db, harvest.farmerId, first)).rejects.toEqual(refusal('offer_ended'));
  expect(await accept(who, id, [first])).toEqual(refused(409, 'offer_ended'));
  await offer(harvest, id, 6);
});

test('weights are compared when both are known, and only the same unit when not', async () => {
  const who = await newBuyer();
  const id = await posted(who, { maxPricePerUnitCents: 450_000 });
  // KES 50 a kilo is the same as KES 4,500 for a sack of 90 kg.
  const loose = await addHarvest(owner, { ...maize, unit: 'kg', grams: 1000, quantity: 2000, priceCents: 5000 });
  await expect(offer(loose, id, 900, 5001)).rejects.toEqual(refusal('price_too_high'));
  const all = await offer(loose, id, 900, 5000);
  expect((await accept(who, id, [all])).status).toBe(201);
  expect((await read(who, id)).status).toBe('fulfilled');

  const crates = await posted(who, {}, ['mangoes', 'crate']);
  const mangoes: Harvest = { product: 'mangoes', unit: 'kg', variety: 'Apple', grams: 1000, quantity: 500, priceCents: 5000, wardId: WARDS.tulimani };
  await expect(offer(await addHarvest(owner, mangoes), crates, 100)).rejects.toEqual(refusal('harvest_does_not_fit'));
  await offer(await addHarvest(owner, { ...mangoes, unit: 'crate', grams: 25_000 }), crates, 10);
});

test('what cannot be asked for', async () => {
  const who = await newBuyer();
  const ask = (change: object) => who.call('POST', '/me/requests', asked('maize-dry', 'sack_90kg', change));
  expect(await ask({ neededFrom: day(-3), neededBy: day(-1) })).toEqual(refused(400, 'invalid_input', ['neededBy']));
  expect(await ask({ neededBy: day(4) })).toEqual(refused(400, 'invalid_input', ['neededBy']));
  expect(await ask({ unitId: 1_000_000 })).toEqual(refused(400, 'invalid_input', ['unitId']));
  expect(await ask({ wardId: 30_000 })).toEqual(refused(400, 'invalid_input', ['wardId']));
  // Rule G4.
  expect(await ask({ notes: 'Call me on 0712 345 678' })).toEqual(refused(400, 'contact_details', ['notes']));
  // Rule B5. Ten at once, and only five fit.
  const answers = await Promise.all(Array.from({ length: 10 }, () => ask({})));
  expect(answers.filter((answer) => answer.status === 201)).toHaveLength(5);
  expect(answers.find((answer) => answer.status !== 201)).toEqual(refused(409, 'too_many_requests'));
});

test("a request is its buyer's own, and nobody sells to themselves", async () => {
  const harvest = await addHarvest(owner, maize);
  const [who, other] = [await newBuyer(), await newBuyer()];
  const id = await posted(who);
  const one = await offer(harvest, id, 5);
  for (const [method, url, body] of [
    ['GET', '', undefined], ['POST', '/withdraw', undefined], ['POST', '/accept', { offerIds: [one], pickup }],
  ] as const) {
    expect(await other.call(method, `/me/requests/${id}${url}`, body)).toEqual(refused(404, 'not_found'));
  }
  // An offer to someone else cannot be accepted through one's own request.
  expect(await accept(other, await posted(other), [one])).toEqual(refused(409, 'offer_ended'));

  // Rule G3: the same person, and someone who is paid on the same number.
  await owner.query('UPDATE users SET payout_phone = $1 WHERE id = $2', [who.phone, harvest.farmerId]);
  await expect(offer(await addHarvest(owner, { ...maize, farmerId: harvest.farmerId }), id, 5)).rejects.toEqual(refusal('own_harvest'));
  await owner.query('UPDATE requests SET buyer_id = $1 WHERE id = $2', [harvest.farmerId, id]);
  expect((await requestsNear(db, harvest.farmerId)).map((near) => near.id)).not.toContain(id);
});

test('a failed acceptance changes nothing', async () => {
  const harvest = await addHarvest(owner, maize);
  const who = await newBuyer();
  const id = await posted(who);
  const one = await offer(harvest, id, 5);
  expect(await accept(who, id, [one], { day: day(21), hour: 9 })).toEqual(refused(400, 'pickup_wrong', ['pickup']));
  expect(await read(who, id)).toMatchObject({ status: 'open', offers: [{ id: one, status: 'pending' }] });
  expect(await stock(harvest)).toBe(0);
});

test('a request ends when its buyer stops it, or its last day is over', async () => {
  const harvest = await addHarvest(owner, maize);
  const who = await newBuyer();
  const [stopped, old] = [await posted(who), await posted(who)];
  const offers = [await offer(harvest, stopped, 5), await offer(harvest, old, 5)];
  await receiveSms(db);
  expect((await who.call('POST', `/me/requests/${stopped}/withdraw`)).status).toBe(204);
  expect(await who.call('POST', `/me/requests/${stopped}/withdraw`)).toEqual(refused(409, 'request_ended'));
  await owner.query(`UPDATE requests SET needed_from = $1, needed_by = $1 WHERE id = $2`, [day(-1), old]);
  // Not yet marked as over, and still no longer open to farmers.
  expect((await requestsNear(db, harvest.farmerId)).map((one) => one.id)).not.toContain(old);
  expect(await expireRequests(db, testKeys)).toBe(1);
  expect(await expireRequests(db, testKeys)).toBe(0);
  expect((await read(who, old)).status).toBe('expired');
  expect(await receiveSms(db)).toHaveLength(2);

  const { rows } = await owner.query<{ status: string }>('SELECT status FROM offers WHERE id = ANY($1) ORDER BY id', [offers]);
  expect(rows.map((row) => row.status)).toEqual(['declined', 'expired']);
  const log = await owner.query(`SELECT from_status, to_status FROM audit_log WHERE entity_id = $1 ORDER BY id`, [stopped]);
  expect(log.rows).toEqual([{ from_status: null, to_status: 'open' }, { from_status: 'open', to_status: 'withdrawn' }]);
});
