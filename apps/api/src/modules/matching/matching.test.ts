import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addDays, mondayOf, todayInKenya, type HarvestMap, type ListingPage, type Match, type Product, type SearchResult } from '@mavuno/shared';
import sharp from 'sharp';
import { afterAll, beforeEach, describe, expect, test } from 'vitest';
import { Browser, newPhone, testApp, testConfig } from '../../../test/app.ts';
import { testDatabase } from '../../../test/database.ts';
import { addHarvest, WARDS, type Harvest } from '../../../test/harvests.ts';

const { db, owner } = await testDatabase();
const folder = await mkdtemp(join(tmpdir(), 'mavuno-search-'));
afterAll(() => rm(folder, { recursive: true }));
const app = await testApp({ db, config: { ...testConfig, PHOTO_FOLDER: folder } });
const visitor = new Browser(app, db);
const products = (await visitor.call('GET', '/products')).body as Product[];
const productOf = (slug: string) => {
  const product = products.find((one) => one.slug === slug);
  if (!product) throw new Error(`No ${slug}`);
  return product;
};
const unitOf = (slug: string, code: string) => productOf(slug).units.find((one) => one.code === code)?.id ?? 0;

const maize = (change: Partial<Harvest> = {}): Harvest => ({
  product: 'maize-dry', unit: 'sack_90kg', variety: 'White', wardId: WARDS.tulimani, quantity: 40, priceCents: 400_000, grams: 90_000, ...change,
});
const greenMaize = (wardId: number): Harvest => ({ product: 'maize-green', unit: 'sack', wardId, quantity: 20, priceCents: 200_000, grams: 60_000 });
const add = (harvest: Harvest) => addHarvest(owner, harvest);

const find = async (slug: string, more: Record<string, string | number> = {}, who = visitor) => {
  const query = new URLSearchParams(
    Object.entries({ productId: productOf(slug).id, wardId: WARDS.nairobi, ...more }).map(([key, value]) => [key, String(value)]),
  );
  const { status, body } = await who.call('GET', `/search?${query}`);
  if (status !== 200) throw new Error(JSON.stringify(body));
  return body as SearchResult;
};
const idsOf = (matches: Match[]) => matches.map((match) => match.id);
const found = async (slug: string, more: Record<string, string | number> = {}) => idsOf((await find(slug, more)).matches);

beforeEach(async () => {
  await owner.query('DELETE FROM listing_photos');
  await owner.query('DELETE FROM lots');
  await owner.query('DELETE FROM listings');
  await owner.query(`UPDATE settings SET value = '50' WHERE key = 'search_results'`);
});

describe('what may appear', () => {
  test('green maize beyond its limit never appears, however little there is', async () => {
    const near = await add(greenMaize(WARDS.kisumu)); // 261 km
    const far = await add(greenMaize(WARDS.busia)); // 347 km
    expect(await found('maize-green')).toEqual([near.id]);
    // From Kisumu itself, Busia is near enough.
    expect((await found('maize-green', { wardId: WARDS.kisumu })).sort()).toEqual([near.id, far.id].sort());
  });

  test('dry maize has no limit', async () => {
    const far = await add(maize({ wardId: WARDS.mandera }));
    expect(await found('maize-dry')).toEqual([far.id]);
  });

  test('only what can still be booked', async () => {
    const shown = await add(maize());
    const hidden = [
      maize({ status: 'draft' }),
      maize({ status: 'withdrawn' }),
      maize({ status: 'suspended' }),
      maize({ booked: 32 }), // 80% of 40: nothing left until it is confirmed
      maize({ from: -3, lastPickup: -1 }),
      maize({ from: -1 }), // Should have begun, but was never confirmed
    ];
    for (const harvest of hidden) await add(harvest);
    const unsafe = await add(maize());
    await owner.query('UPDATE listings SET hidden_at = now() WHERE id = $1', [unsafe.id]);
    const harvestedAndConfirmed = await add(maize({ from: -1, confirmed: true }));
    expect((await found('maize-dry')).sort()).toEqual([shown.id, harvestedAndConfirmed.id].sort());
  });

  test('nothing from an account that was stopped', async () => {
    const { farmerId } = await add(maize());
    const statuses = { active: 1, limited: 1, suspended: 0, banned: 0 };
    for (const [status, count] of Object.entries(statuses)) {
      await owner.query('UPDATE users SET status = $1 WHERE id = $2', [status, farmerId]);
      expect(await found('maize-dry'), status).toHaveLength(count);
    }
  });

  test('the days must overlap', async () => {
    const { id } = await add(maize({ from: 5, lastPickup: 20 }));
    const day = (days: number) => addDays(todayInKenya(), days);
    expect(await found('maize-dry', { from: day(20), to: day(30) })).toEqual([id]);
    expect(await found('maize-dry', { from: day(0), to: day(5) })).toEqual([id]);
    expect(await found('maize-dry', { from: day(21) })).toEqual([]);
    expect(await found('maize-dry', { from: day(0), to: day(4) })).toEqual([]);
  });

  test('the variety that was asked for', async () => {
    const white = await add(maize());
    await add(maize({ variety: 'Yellow' }));
    const variety = productOf('maize-dry').varieties.find((one) => one.nameEn === 'White');
    expect(await found('maize-dry', { varietyId: variety?.id ?? 0 })).toEqual([white.id]);
  });

  test('nobody is offered their own harvest', async () => {
    const both = new Browser(app, db, '10.6.0.1');
    const { body } = await both.signUp(newPhone(), { roles: ['farmer', 'buyer'] });
    await add(maize({ farmerId: (body as { id: string }).id }));
    const other = await add(maize());
    expect(idsOf((await find('maize-dry', {}, both)).matches)).toEqual([other.id]);
    expect(await found('maize-dry')).toHaveLength(2);
  });
});

describe('the order of the results', () => {
  test('the closer one first, when all else is the same', async () => {
    const mombasa = await add(maize({ wardId: WARDS.mombasa }));
    const makueni = await add(maize());
    const kisumu = await add(maize({ wardId: WARDS.kisumu }));
    const { matches } = await find('maize-dry');
    expect(idsOf(matches)).toEqual([makueni.id, kisumu.id, mombasa.id]);
    expect(matches.map((match) => match.distanceKm)).toEqual([73, 261, 439]);
    expect(matches[0]?.reasons).toContain('closest');
  });

  test('the price of a kilogram decides, not the price of a unit', async () => {
    const sacks = await add(maize({ priceCents: 450_000 })); // KES 50 for a kg
    const kilos = await add(maize({ unit: 'kg', grams: 1000, priceCents: 4000, quantity: 900 })); // KES 40
    const { matches } = await find('maize-dry');
    expect(idsOf(matches)).toEqual([kilos.id, sacks.id]);
    expect(matches[0]?.reasons).toContain('cheapest');
    expect(matches[1]?.reasons).not.toContain('cheapest');
  });

  test('then who can be relied on, and who has enough', async () => {
    const plain = await add(maize({ quantity: 10 }));
    const trusted = await add(maize({ quantity: 10, trust: 'trusted' }));
    const large = await add(maize({ quantity: 200 }));
    const unitId = unitOf('maize-dry', 'sack_90kg');
    const { matches } = await find('maize-dry', { quantity: 100, unitId });
    expect(idsOf(matches)).toEqual([trusted.id, large.id, plain.id]);
    expect(matches.map((match) => match.reasons.includes('has_all'))).toEqual([false, true, false]);
  });

  test('someone who breaks what they agreed comes later', async () => {
    const [first, second] = [await add(maize()), await add(maize())];
    expect(await found('maize-dry')).toEqual([first.id, second.id]);
    const buyer = await add(maize({ status: 'withdrawn' }));
    await owner.query(
      `WITH bought AS (INSERT INTO orders (reference, buyer_id, fee_rate_bps, fee_minimum_cents, deposit_rate_bps)
                       VALUES ('MV-BRKEN', $1, 300, 5000, 1000) RETURNING id)
       INSERT INTO lots (order_id, buyer_id, listing_id, farmer_id, quantity, unit_grams, price_per_unit_cents, deposit_cents, fee_cents,
                         pickup_at, respond_by, accepted_at, status, ended_at, broken_by)
       SELECT id, $1, $2, $3, 1, 90000, 400000, 40000, 12000, now(), now(), now(), 'cancelled_by_farmer', now(), 'farmer' FROM bought`,
      [buyer.farmerId, first.id, first.farmerId],
    );
    expect(await found('maize-dry')).toEqual([second.id, first.id]);
  });

  test('the weights are settings', async () => {
    const near = await add(maize({ priceCents: 500_000 }));
    const cheap = await add(maize({ wardId: WARDS.kisumu, priceCents: 400_000 }));
    expect(await found('maize-dry')).toEqual([near.id, cheap.id]);
    await owner.query(`UPDATE settings SET value = '0' WHERE key = 'match_weight_distance'`);
    expect(await found('maize-dry')).toEqual([cheap.id, near.id]);
    await owner.query(`UPDATE settings SET value = '40' WHERE key = 'match_weight_distance'`);
  });

  test('a single result is not called the closest or the cheapest', async () => {
    await add(maize());
    expect((await find('maize-dry')).matches[0]?.reasons).toEqual([]);
  });

  test('says how many there are when it sends only the best', async () => {
    for (let count = 0; count < 3; count++) await add(maize());
    await owner.query(`UPDATE settings SET value = '2' WHERE key = 'search_results'`);
    const { total, matches } = await find('maize-dry');
    expect({ total, sent: matches.length }).toEqual({ total: 3, sent: 2 });
  });
});

describe('how much is needed', () => {
  test('a crate has no fixed weight, so only crates can be counted', async () => {
    const mangoes = { product: 'mangoes', variety: 'Apple', wardId: WARDS.tulimani, quantity: 100, priceCents: 100_000 };
    const crates = await add({ ...mangoes, unit: 'crate', grams: 20_000 });
    const kilos = await add({ ...mangoes, unit: 'kg', grams: 1000 });
    expect(await found('mangoes', { quantity: 10, unitId: unitOf('mangoes', 'crate') })).toEqual([crates.id]);
    // By the kilogram, every weight counts.
    expect((await found('mangoes', { quantity: 10, unitId: unitOf('mangoes', 'kg') })).sort()).toEqual([crates.id, kilos.id].sort());
  });

  test.each([
    ['a product that is not open', { productId: products.find((one) => one.status === 'coming_soon')?.id ?? 0 }, 'productId'],
    ['no place', { wardId: '' }, 'wardId'],
    ['a ward that does not exist', { wardId: 9999 }, 'wardId'],
    ['a quantity without a unit', { quantity: 5 }, 'unitId'],
    ["another product's unit", { quantity: 5, unitId: unitOf('mangoes', 'crate') }, 'unitId'],
    ["another product's variety", { varietyId: productOf('mangoes').varieties[0]?.id ?? 0 }, 'varietyId'],
    ['days in the wrong order', { from: '2027-02-02', to: '2027-02-01' }, 'to'],
  ])('refuses %s', async (_, change, field) => {
    await expect(find('maize-dry', change)).rejects.toThrow(`"fields":["${field}"]`);
  });
});

describe('what stays private', () => {
  test('no pin, farm, name or phone number is sent, and distances ignore the pin', async () => {
    const { id, farmId, farmerId } = await add(maize());
    const before = await visitor.call('GET', `/search?productId=${productOf('maize-dry').id}&wardId=${WARDS.nairobi}`);
    const page = await visitor.call('GET', `/listings/${id}?wardId=${WARDS.nairobi}`);
    const sent = JSON.stringify([before.body, page.body]);
    for (const secret of [farmId, farmerId, 'Mkulima', '+254', '"pin"']) expect(sent).not.toContain(secret);
    // The only point is the middle of the ward, which is public. The pin is 7 km from it.
    const { body: centre } = await visitor.call('GET', `/places/wards/${WARDS.tulimani}/centre`);
    expect((page.body as ListingPage).wardCentre).toEqual(centre);
    expect(sent.match(/latitude/g)).toHaveLength(2);

    // The pin moves to the other side of the country, and nothing a buyer gets may change.
    await owner.query(`UPDATE farms SET pin = ST_MakePoint(34.1, 0.5)::geography WHERE id = $1`, [farmId]);
    const after = await visitor.call('GET', `/search?productId=${productOf('maize-dry').id}&wardId=${WARDS.nairobi}`);
    expect(after.body).toEqual(before.body);
  });

  test('the view that search reads has no pin', async () => {
    const { rows } = await owner.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'searchable_listings' AND column_name LIKE '%pin%'`);
    expect(rows).toEqual([]);
  });
});

describe('one listing', () => {
  test('shows how far it is, and says when that is too far', async () => {
    const { id } = await add(greenMaize(WARDS.busia));
    const open = async (query = '') => (await visitor.call('GET', `/listings/${id}${query}`)).body as ListingPage;
    expect(await open()).toMatchObject({ distanceKm: null, tooFar: false, quantityFree: 16, place: { county: 'Busia' } });
    expect(await open(`?wardId=${WARDS.nairobi}`)).toMatchObject({ distanceKm: 347, tooFar: true });
    expect(await open(`?wardId=${WARDS.kisumu}`)).toMatchObject({ tooFar: false });
  });

  test('is gone once it is withdrawn, and so are its photos', async () => {
    const farmer = new Browser(app, db, '10.6.0.2');
    const { body } = await farmer.signUp(newPhone());
    const { id } = await add(maize({ farmerId: (body as { id: string }).id }));
    const file = await sharp({ create: { width: 40, height: 40, channels: 3, background: 'green' } }).png().toBuffer();
    expect((await farmer.call('POST', `/me/listings/${id}/photos`, file, { 'content-type': 'image/png' })).status).toBe(201);
    const [photo] = ((await visitor.call('GET', `/listings/${id}`)).body as ListingPage).photoIds;
    expect(await visitor.download(`/listings/${id}/photos/${photo}`)).toMatchObject({ status: 200, headers: { 'content-type': 'image/webp' } });

    expect((await farmer.call('POST', `/me/listings/${id}/withdraw`)).status).toBe(204);
    expect((await visitor.call('GET', `/listings/${id}`)).status).toBe(404);
    expect((await visitor.call('GET', `/listings/${id}/photos/${photo}`)).status).toBe(404);
  });
});

describe('combining farmers', () => {
  const need = (quantity: number, unit = 'sack_90kg') => ({ quantity, unitId: unitOf('maize-dry', unit) });
  const partsOf = ({ group }: SearchResult) => group?.parts.map(({ match, units }) => [match.id, units]);

  test('a buyer who needs 100 sacks gets farmers near each other', async () => {
    // Each can sell 40 of 50 before harvest. The three wards lie within 30 km of each other.
    const a = await add(maize({ quantity: 50, wardId: WARDS.tulimani }));
    const b = await add(maize({ quantity: 50, wardId: WARDS.mbooni }));
    const c = await add(maize({ quantity: 50, wardId: WARDS.kithungo }));
    await add(maize({ quantity: 50, wardId: WARDS.kisumu }));
    const result = await find('maize-dry', need(100));
    expect(partsOf(result)).toEqual([[a.id, 40], [b.id, 40], [c.id, 20]]);
    expect(result.group).toMatchObject({ enough: true, quantity: 100, farmers: 3, totalCents: 100 * 400_000 });
    expect(result.group?.days).toEqual({ from: addDays(todayInKenya(), 5), to: addDays(todayInKenya(), 20) });
  });

  test('adds up different units by weight', async () => {
    const sacks = await add(maize({ quantity: 10, confirmed: true }));
    const kilos = await add(maize({ unit: 'kg', grams: 1000, quantity: 900, confirmed: true, priceCents: 5000 }));
    const result = await find('maize-dry', need(15));
    expect(partsOf(result)).toEqual([[sacks.id, 10], [kilos.id, 450]]);
    expect(result.group?.totalCents).toBe(10 * 400_000 + 450 * 5000);
  });

  test('says how much there is when it is not enough', async () => {
    await add(maize({ quantity: 50 }));
    await add(maize({ quantity: 50 }));
    expect((await find('maize-dry', need(100))).group).toMatchObject({ enough: false, quantity: 80, farmers: 2 });
  });

  test('two harvests of one farmer are still one farmer', async () => {
    const { farmerId } = await add(maize({ quantity: 50 }));
    await add(maize({ quantity: 50, farmerId }));
    expect((await find('maize-dry', need(80))).group).toMatchObject({ enough: true, farmers: 1 });
  });

  test('says so when no day suits everyone', async () => {
    await add(maize({ quantity: 50, from: 1, lastPickup: 5 }));
    await add(maize({ quantity: 50, from: 10, lastPickup: 20 }));
    expect((await find('maize-dry', need(80))).group).toMatchObject({ enough: true, days: null });
  });

  test('nothing to combine when one is enough, or no quantity was given', async () => {
    await add(maize({ quantity: 200 }));
    await add(maize({ quantity: 50 }));
    expect((await find('maize-dry', need(100))).group).toBeNull();
    expect((await find('maize-dry')).group).toBeNull();
  });

  test('uses harvests that are too far down the list to be shown', async () => {
    for (let count = 0; count < 4; count++) await add(maize({ quantity: 50 }));
    await owner.query(`UPDATE settings SET value = '1' WHERE key = 'search_results'`);
    const result = await find('maize-dry', need(120));
    expect(result.matches).toHaveLength(1);
    expect(result.group?.parts).toHaveLength(3);
  });

  test('never more harvests than the setting allows', async () => {
    for (let count = 0; count < 10; count++) await add(maize({ quantity: 10, confirmed: true }));
    const { group } = await find('maize-dry', need(100));
    expect(group).toMatchObject({ enough: false, quantity: 80 });
    expect(group?.parts).toHaveLength(8);
  });
});

describe('the harvest map', () => {
  const productId = productOf('mangoes').id;
  const mangoes = (change: Partial<Harvest> = {}): Harvest => ({
    product: 'mangoes', variety: 'Apple', unit: 'crate', grams: 20_000, wardId: WARDS.tulimani, quantity: 100, priceCents: 100_000, ...change,
  });
  const map = async () => (await visitor.call('GET', `/harvest-map?productId=${productId}`)).body as HarvestMap;
  /** Days from today to the Wednesday of a later week. */
  const inWeek = (week: number) => {
    const wednesday = addDays(mondayOf(todayInKenya()), week * 7 + 2);
    return (Date.parse(wednesday) - Date.parse(todayInKenya())) / 86_400_000;
  };

  test('adds up a county in the week its harvests begin', async () => {
    const from = inWeek(2);
    // Two wards of one county.
    for (const wardId of [WARDS.tulimani, WARDS.tulimani, WARDS.mbooni, WARDS.mbooni, WARDS.mbooni]) {
      await add(mangoes({ wardId, from, lastPickup: from + 10 }));
    }
    const { weeks } = await map();
    expect(weeks).toHaveLength(8);
    expect(weeks[0]?.from).toBe(mondayOf(todayInKenya()));
    // 80 crates of 20 kg from each of five.
    expect(weeks[2]?.counties).toMatchObject([{ name: 'Makueni', farmers: 5, kg: 8000 }]);
    expect(weeks.filter((week) => week.counties.length)).toHaveLength(1);
  });

  test('hides what rests on fewer than five farmers', async () => {
    const from = inWeek(1);
    const { farmerId } = await add(mangoes({ from, lastPickup: from + 10 }));
    for (let count = 0; count < 3; count++) await add(mangoes({ from, lastPickup: from + 10 }));
    // Many harvests of one farmer still make one farmer.
    for (let count = 0; count < 3; count++) await add(mangoes({ from, lastPickup: from + 10, farmerId }));
    expect(JSON.stringify(await map())).not.toContain('Makueni');
    await add(mangoes({ from, lastPickup: from + 10 }));
    expect((await map()).weeks[1]?.counties).toMatchObject([{ farmers: 5 }]);
  });

  test('counts what was harvested before and is still there as this week', async () => {
    for (let count = 0; count < 5; count++) await add(mangoes({ from: -10, lastPickup: 10, confirmed: true }));
    expect((await map()).weeks[0]?.counties).toMatchObject([{ name: 'Makueni', farmers: 5, kg: 10_000 }]);
  });
});
