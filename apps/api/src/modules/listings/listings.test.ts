import { addDays, todayInKenya, type Farm, type MyListing, type Product } from '@mavuno/shared';
import { describe, expect, test } from 'vitest';
import { Browser, newPhone, signedInAdmin, testApp } from '../../../test/app.ts';
import { testDatabase } from '../../../test/database.ts';
import { expireListings } from './index.ts';

const { db, owner } = await testDatabase();
const app = await testApp({ db });
const refused = (status: number, code: string, fields?: string[]) =>
  expect.objectContaining({ status, body: { error: fields ? { code, fields } : { code } } }) as unknown;

const products = (await new Browser(app, db).call('GET', '/products')).body as Product[];
function pick(slug: string, unitCode: string, varietyName?: string) {
  const product = products.find((one) => one.slug === slug);
  const unit = product?.units.find((one) => one.code === unitCode);
  const variety = product?.varieties.find((one) => one.nameEn === varietyName);
  if (!product || !unit || (varietyName && !variety)) throw new Error(`No ${slug} ${unitCode} ${varietyName}`);
  return { productId: product.id, unitId: unit.id, varietyId: variety?.id ?? null };
}

let people = 0;
async function farmer() {
  const user = new Browser(app, db, `10.3.${(people += 1)}.1`);
  await user.signUp(newPhone());
  const { id: farmId } = (await user.call('POST', '/me/farms', { name: '', wardId: 1, pin: null })).body as Pick<Farm, 'id'>;
  return { user, farmId };
}

const today = todayInKenya();
const maize = (farmId: string) => ({
  farmId,
  ...pick('maize-dry', 'sack_90kg', 'White'),
  varietyNote: null,
  unitGrams: null,
  pricePerUnitCents: 400_000,
  quantity: 40,
  harvestFrom: addDays(today, 20),
  harvestTo: addDays(today, 30),
  lastPickupDate: addDays(today, 40),
  answers: { drying: 'sun' },
  notes: 'Dried well, sorted',
});
type Input = ReturnType<typeof maize>;

const read = async (user: Browser, id: string) => (await user.call('GET', `/me/listings/${id}`)).body as MyListing;
async function draft(user: Browser, input: object): Promise<string> {
  const { status, body } = await user.call('POST', '/me/listings', input);
  if (status !== 201) throw new Error(JSON.stringify(body));
  return (body as { id: string }).id;
}
async function published(change: Partial<Input> = {}) {
  const { user, farmId } = await farmer();
  const input = { ...maize(farmId), ...change };
  const id = await draft(user, input);
  expect((await user.call('POST', `/me/listings/${id}/publish`, { declared: true })).status).toBe(204);
  return { user, id, input };
}
const changesOf = async (id: string) =>
  (await owner.query<{ action: string; from_status: string | null; to_status: string | null }>(
    `SELECT action, from_status, to_status FROM audit_log WHERE entity_id = $1 ORDER BY created_at, id`, [id])).rows;

describe('listing a harvest', () => {
  test('a farmer lists 40 sacks, and 32 can be booked before harvest', async () => {
    const { user, id } = await published();
    expect(await read(user, id)).toMatchObject({
      status: 'active',
      names: { product: { nameSw: 'Mahindi makavu' }, variety: { nameEn: 'White' }, unit: { nameEn: '90 kg sack' } },
      unitGrams: 90_000,
      pricePerUnitCents: 400_000,
      quantityEstimated: 40,
      quantityBookable: 32,
      harvestFrom: addDays(today, 20),
      harvestConfirmed: false,
      confirmFrom: addDays(today, 17),
      answers: { drying: 'sun' },
    });
    expect((await user.call('GET', '/me/listings')).body).toMatchObject([{ id }]);
    expect(await changesOf(id)).toEqual([
      { action: 'listing.created', from_status: null, to_status: 'draft' },
      { action: 'listing.published', from_status: 'draft', to_status: 'active' },
    ]);
  });

  test.each([
    ['Call me on 0712 345 678'],
    ['nipigie sifuri saba moja mbili tatu nne tano sita saba nane'],
  ])('a note with a phone number is refused: %s', async (notes) => {
    const { user, farmId } = await farmer();
    expect(await user.call('POST', '/me/listings', { ...maize(farmId), notes })).toEqual(refused(400, 'contact_details', ['notes']));
  });

  test('it needs the declaration', async () => {
    const { user, farmId } = await farmer();
    const id = await draft(user, maize(farmId));
    expect(await user.call('POST', `/me/listings/${id}/publish`, { declared: false })).toEqual(refused(400, 'invalid_input', ['declared']));
    expect(await read(user, id)).toMatchObject({ status: 'draft' });
  });

  test('publishing twice at once happens once', async () => {
    const { user, farmId } = await farmer();
    const id = await draft(user, maize(farmId));
    const results = await Promise.all([1, 2].map(() => user.call('POST', `/me/listings/${id}/publish`, { declared: true })));
    expect(results.map((result) => result.status).sort()).toEqual([204, 409]);
    expect(await changesOf(id)).toHaveLength(2);
  });

  test('"Other" needs a note, a crate needs a weight, and both are dropped where they mean nothing', async () => {
    const { user, farmId } = await farmer();
    const other = { ...maize(farmId), ...pick('mangoes', 'crate', 'Other'), answers: { ripeness: 'firm' } };
    expect(await user.call('POST', '/me/listings', other)).toEqual(refused(400, 'invalid_input', ['varietyNote', 'unitGrams']));
    const mangoes = await draft(user, { ...other, varietyNote: 'Boribo', unitGrams: 20_000 });
    expect(await read(user, mangoes)).toMatchObject({ varietyNote: 'Boribo', unitGrams: 20_000 });
    const sacks = await draft(user, { ...maize(farmId), varietyNote: 'Extra', unitGrams: 5 });
    expect(await read(user, sacks)).toMatchObject({ varietyNote: null, unitGrams: 90_000 });
  });

  test('parts that do not belong together are refused', async () => {
    const { user, farmId } = await farmer();
    const other = await farmer();
    const input = maize(farmId);
    const avocados = products.find((one) => one.slug === 'avocados');
    for (const [change, field] of [
      [{ varietyId: pick('mangoes', 'kg', 'Kent').varietyId }, 'varietyId'],
      [{ varietyId: null }, 'varietyId'],
      [{ unitId: pick('mangoes', 'crate').unitId }, 'unitId'],
      [{ farmId: other.farmId }, 'farmId'],
      [{ answers: {} }, 'answers.drying'],
      [{ productId: avocados?.id, unitId: avocados?.units[0]?.id, varietyId: null }, 'productId'],
    ] as const) {
      expect(await user.call('POST', '/me/listings', { ...input, ...change })).toEqual(refused(400, 'invalid_input', [field]));
    }
  });

  test('dates must be in order, not over, and within a year', async () => {
    const { user, farmId } = await farmer();
    const input = maize(farmId);
    for (const [change, field] of [
      [{ harvestTo: addDays(today, 19) }, 'harvestTo'],
      [{ lastPickupDate: addDays(today, 19) }, 'lastPickupDate'],
      [{ harvestFrom: addDays(today, -9), harvestTo: addDays(today, -5), lastPickupDate: addDays(today, -1) }, 'lastPickupDate'],
      [{ harvestTo: addDays(today, 370), lastPickupDate: addDays(today, 370) }, 'lastPickupDate'],
    ] as const) {
      expect(await user.call('POST', '/me/listings', { ...input, ...change })).toEqual(refused(400, 'invalid_input', [field]));
    }
    // Beans from last season are already harvested.
    await draft(user, { ...input, harvestFrom: addDays(today, -200), harvestTo: addDays(today, -190), lastPickupDate: today });
  });

  test('nobody else can see or change it', async () => {
    const { id, input } = await published();
    const { user: other } = await farmer();
    expect((await other.call('GET', '/me/listings')).body).toEqual([]);
    expect(await other.call('GET', `/me/listings/${id}`)).toEqual(refused(404, 'not_found'));
    expect(await other.call('PUT', `/me/listings/${id}`, input)).toEqual(refused(404, 'not_found'));
    for (const [action, body] of [['publish', { declared: true }], ['withdraw', {}], ['confirm', input]] as const) {
      expect(await other.call('POST', `/me/listings/${id}/${action}`, body)).toEqual(refused(404, 'not_found'));
    }
    const admin = await signedInAdmin(app, db);
    expect(await admin.call('GET', '/me/listings')).toEqual(refused(403, 'not_allowed'));
  });

  test('50 open listings at most, even when sent at once', async () => {
    const { user, farmId } = await farmer();
    await owner.query(`UPDATE settings SET value = '3' WHERE key = 'open_listings_per_user'`);
    const results = await Promise.all(Array.from({ length: 5 }, () => user.call('POST', '/me/listings', maize(farmId))));
    await owner.query(`UPDATE settings SET value = '50' WHERE key = 'open_listings_per_user'`);
    expect(results.map((result) => result.status).sort()).toEqual([201, 201, 201, 409, 409]);
  });
});

describe('changing a listing', () => {
  test('everything in a draft, but not what an active one is', async () => {
    const { user, farmId } = await farmer();
    const id = await draft(user, maize(farmId));
    const beans = { ...maize(farmId), ...pick('beans', 'kg', 'Rosecoco'), answers: { crop_age: 'this_season' } };
    expect((await user.call('PUT', `/me/listings/${id}`, beans)).status).toBe(204);
    await user.call('POST', `/me/listings/${id}/publish`, { declared: true });
    expect(await user.call('PUT', `/me/listings/${id}`, maize(farmId))).toEqual(refused(409, 'listing_fixed'));
    expect((await user.call('PUT', `/me/listings/${id}`, { ...beans, quantity: 100, pricePerUnitCents: 9_050 })).status).toBe(204);
    expect(await read(user, id)).toMatchObject({ quantityEstimated: 100, quantityBookable: 80, pricePerUnitCents: 9_050 });
  });

  test('withdrawing ends it', async () => {
    const { user, id, input } = await published();
    expect((await user.call('POST', `/me/listings/${id}/withdraw`)).status).toBe(204);
    expect(await user.call('POST', `/me/listings/${id}/withdraw`)).toEqual(refused(409, 'listing_not_open'));
    expect(await user.call('PUT', `/me/listings/${id}`, input)).toEqual(refused(409, 'listing_not_open'));
    expect((await changesOf(id)).at(-1)).toEqual({ action: 'listing.withdrawn', from_status: 'active', to_status: 'withdrawn' });
  });
});

describe('confirming the harvest', () => {
  const soon = { harvestFrom: addDays(today, 3), harvestTo: addDays(today, 5), lastPickupDate: addDays(today, 9) };

  test('opens all of it for booking, from three days before', async () => {
    const early = await published({ ...soon, harvestFrom: addDays(today, 4) });
    expect(await early.user.call('POST', `/me/listings/${early.id}/confirm`, { quantity: 40, ...soon, harvestFrom: addDays(today, 4) }))
      .toEqual(refused(409, 'too_early_to_confirm'));

    const { user, id } = await published(soon);
    expect((await user.call('POST', `/me/listings/${id}/confirm`, { quantity: 36, ...soon })).status).toBe(204);
    expect(await read(user, id)).toMatchObject({ quantityEstimated: 36, quantityBookable: 36, harvestConfirmed: true });
  });

  test('a harvest that moves far away must be confirmed again', async () => {
    const { user, id, input } = await published(soon);
    await user.call('POST', `/me/listings/${id}/confirm`, { quantity: 40, ...soon });
    expect((await user.call('PUT', `/me/listings/${id}`, { ...input, notes: 'Sorted' })).status).toBe(204);
    expect(await read(user, id)).toMatchObject({ harvestConfirmed: true, quantityBookable: 40 });
    const later = { harvestFrom: addDays(today, 10), harvestTo: addDays(today, 12), lastPickupDate: addDays(today, 20) };
    await user.call('PUT', `/me/listings/${id}`, { ...input, ...later });
    expect(await read(user, id)).toMatchObject({ harvestConfirmed: false, quantityBookable: 32 });
  });
});

describe('never oversell', () => {
  test('the quantity cannot go below what is promised', async () => {
    const { user, id, input } = await published();
    await owner.query('UPDATE listings SET quantity_held = 10, quantity_booked = 14 WHERE id = $1', [id]);
    expect(await user.call('PUT', `/me/listings/${id}`, { ...input, quantity: 29 })).toEqual(refused(409, 'quantity_promised', ['quantity']));
    // 80% of 30 is exactly the 24 that are promised.
    expect((await user.call('PUT', `/me/listings/${id}`, { ...input, quantity: 30 })).status).toBe(204);
    expect(await user.call('POST', `/me/listings/${id}/withdraw`)).toEqual(refused(409, 'quantity_promised'));
  });

  test('a booking and a smaller harvest at the same moment cannot both win', async () => {
    const { user, id, input } = await published();
    const booking = await owner.connect();
    try {
      await booking.query('BEGIN');
      await booking.query('UPDATE listings SET quantity_held = quantity_held + 30 WHERE id = $1', [id]);
      const change = user.call('PUT', `/me/listings/${id}`, { ...input, quantity: 10 });
      // Long enough for the change to be waiting for the row.
      await expect.poll(async () => (await owner.query(`SELECT FROM pg_locks WHERE NOT granted`)).rowCount).toBeGreaterThan(0);
      await booking.query('COMMIT');
      expect(await change).toEqual(refused(409, 'quantity_promised', ['quantity']));
    } finally {
      booking.release();
    }
    expect(await read(user, id)).toMatchObject({ quantityEstimated: 40, quantityHeld: 30 });
  });

  test('the database refuses it even if the code is wrong', async () => {
    const { id } = await published();
    await expect(owner.query('UPDATE listings SET quantity_held = 33 WHERE id = $1', [id])).rejects.toThrow('listings_never_oversell');
    await expect(owner.query('UPDATE listings SET quantity_bookable = 41 WHERE id = $1', [id])).rejects.toThrow('listings_bookable');
    const { rows } = await owner.query<{ id: number }>(`SELECT id FROM varieties WHERE name_en = 'Kent'`);
    await expect(owner.query('UPDATE listings SET variety_id = $1 WHERE id = $2', [rows[0]?.id, id])).rejects.toThrow('variety_id_product_id_fkey');
  });
});

test('active listings expire the day after the last pickup', async () => {
  const over = await published();
  const lastDay = await published({ harvestFrom: today, harvestTo: today, lastPickupDate: today });
  await owner.query(`UPDATE listings SET harvest_from = $1, harvest_to = $1, last_pickup_date = $1 WHERE id = $2`, [addDays(today, -1), over.id]);
  expect(await expireListings(db)).toBe(1);
  expect(await expireListings(db)).toBe(0);
  expect(await read(over.user, over.id)).toMatchObject({ status: 'expired' });
  expect(await read(lastDay.user, lastDay.id)).toMatchObject({ status: 'active' });
  expect((await changesOf(over.id)).at(-1)).toEqual({ action: 'listing.expired', from_status: 'active', to_status: 'expired' });
});
