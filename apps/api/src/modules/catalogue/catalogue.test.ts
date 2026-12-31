import { productSchema, type Product, type Suggestion } from '@mavuno/shared';
import { describe, expect, test } from 'vitest';
import { Browser, newPhone, receiveSms, signedInAdmin, testApp } from '../../../test/app.ts';
import { testDatabase } from '../../../test/database.ts';

const { db, owner } = await testDatabase();
const app = await testApp({ db });

const refused = (status: number, code: string, fields?: string[]) =>
  expect.objectContaining({ status, body: { error: fields ? { code, fields } : { code } } }) as unknown;

async function trader(language: 'en' | 'sw' = 'en') {
  const user = new Browser(app, db, `10.1.${Math.floor(Math.random() * 250)}.1`);
  const phone = newPhone();
  await user.signUp(phone, { language });
  return { user, phone };
}
const admin = await signedInAdmin(app, db);

async function products(): Promise<Product[]> {
  return (await admin.call('GET', '/products')).body as Product[];
}
async function product(slug: string): Promise<Product> {
  const found = (await products()).find((one) => one.slug === slug);
  if (!found) throw new Error(`No product ${slug}`);
  return found;
}
/** Suggests a product and gives the suggestion as the admin sees it. */
async function suggested(user: Browser, name: string): Promise<Suggestion> {
  expect((await user.call('POST', '/suggestions', { name })).status).toBe(201);
  const queue = (await admin.call('GET', '/admin/suggestions')).body as Suggestion[];
  const found = queue.find((one) => one.name === name);
  if (!found) throw new Error('Not in the queue');
  return found;
}

describe('the starting catalogue', () => {
  test('has the products of the plan, each complete', async () => {
    const all = await products();
    expect(all.filter((one) => one.status === 'active').map((one) => one.slug)).toEqual([
      'beans', 'maize-dry', 'maize-green', 'mangoes', 'matoke', 'oranges',
    ]);
    expect(all.filter((one) => one.status === 'coming_soon')).toHaveLength(37);
    // The questions are jsonb, which the database does not check.
    for (const one of all) {
      expect(() => productSchema.parse(one)).not.toThrow();
      expect(one.units.length, one.slug).toBeGreaterThan(0);
    }
  });

  test('keeps dry and green maize apart, in one menu item', async () => {
    const [dry, green] = [await product('maize-dry'), await product('maize-green')];
    expect([dry.menuGroup, green.menuGroup]).toEqual(['maize', 'maize']);
    expect([dry.maxDistanceKm, green.maxDistanceKm]).toEqual([null, 300]);
    expect(dry.units.map((unit) => unit.grams)).toEqual([90_000, 1000]);
  });
});

describe('suggesting a product', () => {
  test('an admin approves it, and the person is told in their language', async () => {
    const { user, phone } = await trader('sw');
    const { id } = await suggested(user, 'Dragon fruit');
    expect(await admin.call('POST', `/admin/suggestions/${id}/decision`, {
      decision: 'approve', nameEn: 'Dragon fruit', nameSw: 'Tunda joka',
    })).toMatchObject({ status: 204 });

    expect(await product('dragon-fruit')).toMatchObject({ status: 'coming_soon', nameSw: 'Tunda joka', units: [{ code: 'kg' }] });
    expect((await user.call('GET', '/me/suggestions')).body).toMatchObject([{ status: 'approved', product: { nameSw: 'Tunda joka' } }]);
    expect(await receiveSms(db)).toEqual([
      { phone, text: 'Mavuno: asante. Pendekezo lako "Dragon fruit" sasa liko kwenye orodha yetu ya mazao.' },
    ]);
    const { rows } = await owner.query(`SELECT from_status, to_status FROM audit_log WHERE entity_id = $1`, [id]);
    expect(rows).toEqual([{ from_status: 'pending', to_status: 'approved' }]);
  });

  test('it can be merged, or declined with a reason', async () => {
    const { user, phone } = await trader();
    const mangoes = await product('mangoes');
    const merged = await suggested(user, 'Embe');
    await admin.call('POST', `/admin/suggestions/${merged.id}/decision`, { decision: 'merge', productId: mangoes.id });
    const declined = await suggested(user, 'Firewood');
    const decline = `/admin/suggestions/${declined.id}/decision`;
    expect(await admin.call('POST', decline, { decision: 'decline', reason: '' })).toEqual(refused(400, 'invalid_input', ['reason']));
    await admin.call('POST', decline, { decision: 'decline', reason: 'Mavuno is only for food.' });

    expect((await user.call('GET', '/me/suggestions')).body).toMatchObject([
      { status: 'declined', decisionReason: 'Mavuno is only for food.' },
      { status: 'merged', product: { nameEn: 'Mangoes' } },
    ]);
    expect((await receiveSms(db)).filter((sms) => sms.phone === phone).map((sms) => sms.text).sort()).toEqual([
      'Mavuno: thank you. "Embe" is on our list already, as "Mangoes".',
      'Mavuno: we cannot add "Firewood" for now. Sign in to Mavuno to see why.',
    ]);
  });

  test('two admins deciding at once make one decision and one product', async () => {
    const { user, phone } = await trader();
    const { id } = await suggested(user, 'Jackfruit');
    const results = await Promise.all([
      admin.call('POST', `/admin/suggestions/${id}/decision`, { decision: 'approve', nameEn: 'Jackfruit', nameSw: 'Fenesi' }),
      admin.call('POST', `/admin/suggestions/${id}/decision`, { decision: 'approve', nameEn: 'Jackfruits', nameSw: 'Mafenesi' }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([204, 409]);
    expect((await products()).filter((one) => one.nameEn.startsWith('Jackfruit'))).toHaveLength(1);
    expect((await receiveSms(db)).filter((sms) => sms.phone === phone)).toHaveLength(1);
  });

  test('a name that is taken is refused, and the suggestion stays in the queue', async () => {
    const { user } = await trader();
    const { id } = await suggested(user, 'mangoes!');
    expect(
      await admin.call('POST', `/admin/suggestions/${id}/decision`, { decision: 'approve', nameEn: 'Mangoes', nameSw: 'Maembe' }),
    ).toEqual(refused(409, 'name_taken', ['nameEn']));
    expect((await admin.call('GET', '/admin/suggestions')).body).toContainEqual(expect.objectContaining({ id }));
  });

  test('a phone number in it is refused, with its own reason', async () => {
    const { user } = await trader();
    expect(await user.call('POST', '/suggestions', { name: 'Quail eggs', notes: 'Call me on zero 712 345 678' })).toEqual(
      refused(400, 'contact_details', ['notes']),
    );
  });

  test('five may wait at a time, even when sent all at once', async () => {
    const { user } = await trader();
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, index) => user.call('POST', '/suggestions', { name: `Herb number ${index}` })),
    );
    expect(results.filter((result) => result.status === 201)).toHaveLength(5);
    expect(results.filter((result) => result.status === 429)).toHaveLength(3);
  });
});

describe('looking after products', () => {
  const edit = (one: Product, change: object) => ({
    nameEn: one.nameEn, nameSw: one.nameSw, status: one.status, maxDistanceKm: one.maxDistanceKm, ...change,
  });

  test('people who are waiting are told once when a product opens', async () => {
    const avocados = await product('avocados');
    const { user, phone } = await trader();
    await user.call('PUT', `/products/${avocados.id}/interest`);
    expect((await user.call('PUT', `/products/${avocados.id}/interest`)).status).toBe(204);
    expect((await user.call('GET', '/me/interests')).body).toEqual([avocados.id]);
    expect((await admin.call('GET', '/admin/products')).body).toContainEqual(expect.objectContaining({ slug: 'avocados', interested: 1 }));

    const url = `/admin/products/${avocados.id}`;
    for (const status of ['active', 'active', 'hidden', 'active']) await admin.call('PUT', url, edit(avocados, { status }));
    expect((await receiveSms(db)).filter((sms) => sms.phone === phone)).toHaveLength(1);
    expect((await user.call('GET', '/me/interests')).body).toEqual([]);
  });

  test('someone who asks again after it closed is told again', async () => {
    const lemons = await product('lemons');
    const { user, phone } = await trader();
    const url = `/admin/products/${lemons.id}`;
    for (let round = 0; round < 2; round++) {
      expect((await user.call('PUT', `/products/${lemons.id}/interest`)).status).toBe(204);
      await admin.call('PUT', url, edit(lemons, { status: 'active' }));
      await admin.call('PUT', url, edit(lemons, { status: 'coming_soon' }));
    }
    expect((await receiveSms(db)).filter((sms) => sms.phone === phone)).toHaveLength(2);
  });

  test('a hidden product is not shown, and an open one takes no interest', async () => {
    const wheat = await product('wheat');
    await admin.call('PUT', `/admin/products/${wheat.id}`, edit(wheat, { status: 'hidden' }));
    expect((await products()).map((one) => one.slug)).not.toContain('wheat');
    const { user } = await trader();
    for (const id of [wheat.id, (await product('beans')).id, 99999]) {
      expect(await user.call('PUT', `/products/${id}/interest`)).toEqual(refused(404, 'not_found'));
    }
  });

  test('interest can be taken back', async () => {
    const honey = await product('honey');
    const { user } = await trader();
    await user.call('PUT', `/products/${honey.id}/interest`);
    await user.call('DELETE', `/products/${honey.id}/interest`);
    expect((await user.call('GET', '/me/interests')).body).toEqual([]);
  });

  test('varieties and units can be added, but not twice', async () => {
    const { id } = await product('potatoes');
    const variety = { nameEn: 'Shangi', nameSw: 'Shangi', needsNote: false };
    expect((await admin.call('POST', `/admin/products/${id}/varieties`, variety)).status).toBe(201);
    expect(await admin.call('POST', `/admin/products/${id}/varieties`, variety)).toEqual(refused(409, 'name_taken', ['nameEn']));
    const unit = { nameEn: '50 kg sack', nameSw: 'Gunia la kilo 50', grams: 50_000 };
    expect((await admin.call('POST', `/admin/products/${id}/units`, unit)).status).toBe(201);
    expect(await admin.call('POST', '/admin/products/99999/units', unit)).toEqual(refused(404, 'not_found'));
    expect(await product('potatoes')).toMatchObject({
      varieties: [{ nameEn: 'Shangi' }],
      units: [{ code: 'kg' }, { code: '50_kg_sack', grams: 50_000 }],
    });
  });

  test('only an admin may do it', async () => {
    const { user } = await trader();
    for (const [method, url] of [['GET', '/admin/products'], ['GET', '/admin/suggestions']] as const) {
      expect(await user.call(method, url)).toEqual(refused(403, 'not_allowed'));
      expect(await new Browser(app, db).call(method, url)).toEqual(refused(401, 'not_signed_in'));
    }
  });
});

test('a name with a phone number cannot sign up', async () => {
  const user = new Browser(app, db, '10.1.255.1');
  expect(await user.signUp(newPhone(), { businessName: 'Fresh 0712 345 678' })).toEqual(
    refused(400, 'contact_details', ['businessName']),
  );
});
