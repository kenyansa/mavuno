import type { Demo, DemoStory, HarvestMap, Order, SearchResult } from '@mavuno/shared';
import { expect, test, vi } from 'vitest';
import { Browser, signedInStaff, testApp, testConfig } from '../../../test/app.ts';
import { testDatabase } from '../../../test/database.ts';
import { addHarvest, WARDS } from '../../../test/harvests.ts';
import { TestMpesa } from '../../../test/mpesa.ts';
import { readConfig } from '../../config.ts';
import { allProducts } from '../catalogue/index.ts';
import { fillSamples } from './samples.ts';

// Each visitor is five new people, which a busy computer needs time for.
vi.setConfig({ testTimeout: 20_000 });
const { db, owner } = await testDatabase();
const app = await testApp({ db, config: { ...testConfig, DEMO: true } });
const mpesa = new TestMpesa(db, owner);

/** Someone who has just begun the story. */
async function visitor() {
  const browser = new Browser(app, db);
  const { status, body } = await browser.call('POST', '/demo/start', { language: 'en' });
  expect(status).toBe(201);
  await mpesa.settle();
  const be = async (part: string) => expect((await browser.call('POST', '/demo/be', { part })).status).toBe(204);
  const story = async (): Promise<DemoStory> => {
    const { story: found } = (await browser.call('GET', '/demo')).body as Demo;
    if (!found) throw new Error('No story');
    return found;
  };
  const find = async () => {
    const { search } = body as DemoStory;
    const asked = new URLSearchParams(Object.entries(search).map(([key, value]) => [key, String(value)]));
    return (await browser.call('GET', `/search?${asked}`)).body as SearchResult;
  };
  return { browser, be, story, find };
}

/** As far as a problem with the oranges, which support has to decide. */
async function withDispute() {
  const person = await visitor();
  await person.be('buyer');
  const { problemLotId } = await person.story();
  const reported = await person.browser.call('POST', `/me/lots/${problemLotId}/dispute`, { kind: 'not_there', reason: 'Nobody was at the farm.' });
  expect(reported.status).toBe(204);
  await person.be('support');
  return { ...person, disputeId: (await person.story()).disputeId ?? '' };
}

test('a visitor can follow the whole story', async () => {
  const { browser, be, story, find } = await visitor();
  expect(await story()).toMatchObject({ current: null, done: [], orderId: null, code: null, canReport: true });

  await be('farmer');
  const { harvestId, problemLotId } = await story();
  expect((await browser.call('POST', `/me/listings/${harvestId}/publish`, { declared: true })).status).toBe(204);
  expect(await story()).toMatchObject({ current: 'farmer', done: ['publish'] });

  // Others may sell mangoes too, and more of them.
  await addHarvest(owner, { product: 'mangoes', variety: 'Apple', unit: 'crate', grams: 20_000, quantity: 20, priceCents: 120_000, wardId: WARDS.tulimani });
  await be('buyer');
  const { group } = await find();
  expect(group).toMatchObject({ enough: true, farmers: 3, quantity: 10 });
  const placed = await browser.call('POST', '/me/orders', {
    wardId: WARDS.nairobi,
    pickup: { day: group?.days?.from, hour: 9 },
    lots: group?.parts.map(({ match, units }) => ({ listingId: match.id, quantity: units, pricePerUnitCents: match.pricePerUnitCents })),
  });
  expect(placed.status).toBe(201);
  expect((await story()).done).toEqual(['publish', 'order']);

  // The two neighbours answer by themselves. Wanjiru is the visitor.
  await be('farmer');
  const order = async () => {
    await be('buyer');
    return (await browser.call('GET', `/me/orders/${(await story()).orderId}`)).body as Order;
  };
  expect((await order()).lots.map((lot) => lot.status).toSorted()).toEqual(['accepted', 'accepted', 'offered']);
  const own = (await order()).lots.find((lot) => lot.listingId === harvestId);
  await be('farmer');
  expect((await browser.call('POST', `/me/bookings/${own?.id}/answer`, { accept: true })).status).toBe(204);
  await be('buyer');
  expect((await browser.call('POST', `/me/orders/${(await story()).orderId}/pay`)).status).toBe(204);
  await mpesa.settle();
  const { code, done } = await story();
  expect(done).toEqual(['publish', 'order', 'accept', 'pay']);
  await be('farmer');
  expect((await browser.call('POST', `/me/bookings/${own?.id}/handover`, { code, quantity: own?.quantity })).status).toBe(204);

  await be('buyer');
  const problem = { kind: 'not_there', reason: 'Nobody was at the farm.' };
  expect((await browser.call('POST', `/me/lots/${problemLotId}/dispute`, problem)).status).toBe(204);
  await be('support');
  const { disputeId } = await story();
  expect((await browser.call('GET', `/admin/disputes/${disputeId}`)).body).toMatchObject({ dispute: { answer: expect.stringContaining('funeral') as string } });
  const decision = { outcome: 'refunded', reason: 'The farmer was not there.' };
  expect((await browser.call('POST', `/admin/disputes/${disputeId}/decision`, decision)).status).toBe(204);
  expect((await story()).done).toEqual(['publish', 'order', 'accept', 'pay', 'hand_over', 'report', 'decide']);
});

test('visitors never find the harvests of another visitor, and nor does anyone else', async () => {
  const one = await visitor();
  const other = await visitor();
  await one.be('buyer');
  await other.be('buyer');
  const ids = async (person: typeof one) => (await person.find()).matches.map((match) => match.id);
  const [own, theirs] = [await ids(one), await ids(other)];
  expect(own).toHaveLength(2);
  expect(theirs).toHaveLength(2);
  expect(own.filter((id) => theirs.includes(id))).toEqual([]);

  const { search } = await one.story();
  const asked = new URLSearchParams(Object.entries(search).map(([key, value]) => [key, String(value)]));
  expect((await new Browser(app, db).call('GET', `/search?${asked}`)).body).toMatchObject({ total: 0, matches: [] });
});

test('a request in the demo reaches only the farmers of its own cast', async () => {
  const one = await visitor();
  await visitor();
  await one.be('buyer');
  const { rows: [buyer] } = await owner.query<{ id: string }>(`SELECT user_id AS id FROM demo_people WHERE part = 'buyer' ORDER BY created_at DESC OFFSET 1 LIMIT 1`);
  const { search } = await one.story();
  await owner.query(
    `INSERT INTO requests (buyer_id, product_id, unit_id, quantity, ward_id, needed_from, needed_by) VALUES ($1, $2, $3, 5, $4, current_date + 14, current_date + 20)`,
    [buyer?.id, search.productId, search.unitId, WARDS.nairobi]);
  const { rows } = await owner.query<{ same: boolean }>(`SELECT cast_of(farmer_id) = cast_of($1) AS same FROM requests_near_farmers`, [buyer?.id]);
  expect(rows.map((row) => row.same)).toEqual([true, true, true]);
});

test('the support person of a visitor sees that visitor only', async () => {
  const one = await withDispute();
  const other = await withDispute();
  expect((await one.browser.call('GET', '/admin/disputes')).body).toMatchObject([{ id: one.disputeId }]);
  const decision = { outcome: 'refunded', reason: 'Not mine to decide.' };
  expect((await one.browser.call('GET', `/admin/disputes/${other.disputeId}`)).status).toBe(403);
  expect((await one.browser.call('POST', `/admin/disputes/${other.disputeId}/decision`, decision)).status).toBe(403);
  // ID numbers, reports and everything else that only staff see.
  for (const url of ['/admin/identity', '/admin/conduct', `/admin/people/${crypto.randomUUID()}`]) {
    expect((await one.browser.call('GET', url)).status, url).toBe(403);
  }
  // Our own people are not bothered with any of it.
  expect((await (await signedInStaff(app, db, 'support')).call('GET', '/admin/disputes')).body).toEqual([]);
});

test('without a cast nobody can be anyone, and a false cookie is no cast', async () => {
  const browser = new Browser(app, db);
  expect((await browser.call('POST', '/demo/be', { part: 'support' })).status).toBe(404);
  browser.cookies.set('mavuno_demo', 'e30.AAAA');
  expect((await browser.call('POST', '/demo/be', { part: 'support' })).status).toBe(404);
  expect((await browser.call('GET', '/demo')).body).toEqual({ isOn: true, story: null });
  // The neighbours are not for visitors to play.
  const { browser: own } = await visitor();
  expect((await own.call('POST', '/demo/be', { part: 'neighbour' })).status).toBe(400);
});

test('only so many visitors can start in an hour', async () => {
  const { rows: [now] } = await owner.query<{ count: number }>(`SELECT count(*)::int AS count FROM demo_people WHERE part = 'farmer'`);
  await owner.query(`UPDATE settings SET value = to_jsonb($1::int) WHERE key = 'demo_visitors_per_hour'`, [now?.count]);
  const { status, body } = await new Browser(app, db).call('POST', '/demo/start', { language: 'sw' });
  await owner.query(`UPDATE settings SET value = '60' WHERE key = 'demo_visitors_per_hour'`);
  expect(status).toBe(429);
  expect(body).toMatchObject({ error: { code: 'demo_busy' } });
});

test('without the setting there is no demo', async () => {
  const normal = new Browser(await testApp({ db }), db);
  expect((await normal.call('GET', '/demo')).body).toEqual({ isOn: false, story: null });
  expect((await normal.call('POST', '/demo/start', { language: 'en' })).status).toBe(404);
  expect((await normal.call('POST', '/demo/be', { part: 'support' })).status).toBe(404);
});

test('the demo refuses to run where a real phone could be reached', () => {
  const env = { DATABASE_URL: 'postgresql://unused', SECRET_KEY: Buffer.alloc(32, 7).toString('base64'), WEB_ORIGIN: 'http://localhost:5180' };
  expect(readConfig({ ...env, DEMO: 'on' }).DEMO).toBe(true);
  expect(readConfig(env).DEMO).toBe(false);
  expect(() => readConfig({ ...env, DEMO: 'on', SMS_PROVIDER: 'africastalking', AFRICASTALKING_API_KEY: 'x' })).toThrow('DEMO works only with the fake');
});

// Three times 42 farmers, one after the other.
test('the samples fill search and the map, and doing it again adds nothing', { timeout: 30_000 }, async () => {
  await visitor();
  await fillSamples(db);
  const count = async () => (await owner.query<{ count: number }>('SELECT count(*)::int AS count FROM listings')).rows[0]?.count;
  const before = await count();
  await fillSamples(db);
  expect(await count()).toBe(before);

  const mangoes = (await allProducts(db)).find((one) => one.slug === 'mangoes');
  const { weeks } = (await new Browser(app, db).call('GET', `/harvest-map?productId=${mangoes?.id}`)).body as HarvestMap;
  // Six farmers in Makueni, without the visitors' own.
  expect(weeks.flatMap((week) => week.counties).map(({ name, farmers }) => ({ name, farmers }))).toEqual(
    expect.arrayContaining([{ name: 'Makueni', farmers: 6 }, { name: 'Kilifi', farmers: 5 }]) as unknown[]);

  // Once its time is over, each farmer offers something new.
  await owner.query(`UPDATE listings SET status = 'expired' WHERE farmer_id IN (SELECT id FROM users WHERE phone LIKE '+254198000%')`);
  await fillSamples(db);
  expect(await count()).toBe((before ?? 0) + 42);
});
