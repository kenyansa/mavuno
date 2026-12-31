import type { Farm } from '@mavuno/shared';
import { describe, expect, test } from 'vitest';
import { Browser, newPhone, testApp } from '../../../test/app.ts';
import { testDatabase } from '../../../test/database.ts';

const { db, owner } = await testDatabase();
const app = await testApp({ db });

const refused = (status: number, code: string, fields?: string[]) =>
  expect.objectContaining({ status, body: { error: fields ? { code, fields } : { code } } }) as unknown;

let people = 0;
async function signUp(roles: ('farmer' | 'buyer')[] = ['farmer']) {
  const user = new Browser(app, db, `10.2.${(people += 1)}.1`);
  const phone = newPhone();
  await user.signUp(phone, { roles });
  const { rows } = await owner.query<{ id: string }>('SELECT id FROM users WHERE phone = $1', [phone]);
  return { user, id: rows[0]?.id ?? '' };
}

// Tulimani, in Makueni.
const { rows: tulimani } = await owner.query<{ id: number; latitude: number; longitude: number }>(`
  SELECT id, ST_Y(centre::geometry) AS latitude, ST_X(centre::geometry) AS longitude FROM wards WHERE name = 'Tulimani'`);
const ward = tulimani[0] ?? { id: 0, latitude: 0, longitude: 0 };
const pin = { latitude: ward.latitude + 0.01, longitude: ward.longitude };
const farm = { name: 'Shamba la juu', wardId: ward.id, pin };

const farmsOf = async (user: Browser) => (await user.call('GET', '/me/farms')).body as Farm[];

describe('my farms', () => {
  test('a farmer adds a farm, and sees it with its pin', async () => {
    const { user } = await signUp();
    expect((await user.call('POST', '/me/farms', farm)).status).toBe(201);
    const [saved] = await farmsOf(user);
    expect(saved).toMatchObject({ name: 'Shamba la juu', verified: false, place: { ward: 'Tulimani', county: 'Makueni' } });
    expect(saved?.pin?.latitude).toBeCloseTo(pin.latitude, 6);
    expect(saved?.pin?.longitude).toBeCloseTo(pin.longitude, 6);
  });

  test('the name and the pin are optional', async () => {
    const { user } = await signUp();
    expect((await user.call('POST', '/me/farms', { name: '', wardId: ward.id, pin: null })).status).toBe(201);
    expect(await farmsOf(user)).toMatchObject([{ name: null, pin: null }]);
  });

  test('a pin far from the ward, or outside Kenya, is refused', async () => {
    const { user } = await signUp();
    const mombasa = { latitude: -4.05, longitude: 39.67 };
    expect(await user.call('POST', '/me/farms', { ...farm, pin: mombasa })).toEqual(refused(400, 'pin_too_far', ['pin']));
    const swapped = { latitude: pin.longitude, longitude: pin.latitude };
    expect(await user.call('POST', '/me/farms', { ...farm, pin: swapped })).toEqual(refused(400, 'invalid_input', ['pin']));
    expect(await user.call('POST', '/me/farms', { ...farm, wardId: 32_000 })).toEqual(refused(400, 'invalid_input', ['wardId']));
    expect(await farmsOf(user)).toEqual([]);
  });

  test('a phone number in the name is refused', async () => {
    const { user } = await signUp();
    expect(await user.call('POST', '/me/farms', { ...farm, name: 'Juu 0712 345 678' })).toEqual(
      refused(400, 'contact_details', ['name']),
    );
  });

  test('nobody can see or change the farm of someone else', async () => {
    const { user } = await signUp();
    const { id } = (await user.call('POST', '/me/farms', farm)).body as { id: string };
    const { user: other } = await signUp();
    expect(await farmsOf(other)).toEqual([]);
    expect(await other.call('PUT', `/me/farms/${id}`, { ...farm, name: 'Mine now' })).toEqual(refused(404, 'not_found'));
    expect(await farmsOf(user)).toMatchObject([{ name: 'Shamba la juu' }]);
    const { user: buyer } = await signUp(['buyer']);
    expect(await buyer.call('GET', '/me/farms')).toEqual(refused(403, 'not_allowed'));
  });

  test('ten farms at most, even when sent all at once', async () => {
    const { user } = await signUp();
    const results = await Promise.all(Array.from({ length: 12 }, () => user.call('POST', '/me/farms', farm)));
    expect(results.filter((result) => result.status === 201)).toHaveLength(10);
    expect(results.filter((result) => result.status === 409)).toHaveLength(2);
  });
});

describe('verification', () => {
  async function verifiedFarm() {
    const { user, id: ownerId } = await signUp();
    const { id } = (await user.call('POST', '/me/farms', farm)).body as { id: string };
    const { id: agent } = await signUp();
    await owner.query('UPDATE farms SET verified_by = $1, verified_at = now() WHERE id = $2', [agent, id]);
    return { user, ownerId, id, agent };
  }

  test('a new name keeps it, but a new place loses it', async () => {
    const { user, id } = await verifiedFarm();
    await user.call('PUT', `/me/farms/${id}`, { ...farm, name: 'Shamba la chini' });
    expect(await farmsOf(user)).toMatchObject([{ name: 'Shamba la chini', verified: true }]);
    await user.call('PUT', `/me/farms/${id}`, { ...farm, pin: { ...pin, latitude: pin.latitude + 0.05 } });
    expect(await farmsOf(user)).toMatchObject([{ verified: false }]);
  });

  test('not by the owner, nor by the agent who registered them', async () => {
    const { ownerId, id, agent } = await verifiedFarm();
    await owner.query('UPDATE users SET registered_by = $1 WHERE id = $2', [agent, ownerId]);
    for (const who of [agent, ownerId]) {
      await expect(owner.query('UPDATE farms SET verified_by = $1 WHERE id = $2', [who, id])).rejects.toThrow(/may not verify/);
    }
  });
});

test('the audit log never holds a pin', async () => {
  const { rows } = await owner.query<{ details: object }>(`SELECT details FROM audit_log WHERE entity_type = 'farm'`);
  expect(rows.length).toBeGreaterThan(0);
  for (const { details } of rows) expect(JSON.stringify(details)).not.toMatch(/latitude|longitude|\d\.\d/);
});

test('the middle of a ward is public, to open the map there', async () => {
  const { status, body } = await new Browser(app, db).call('GET', `/places/wards/${ward.id}/centre`);
  expect({ status, body }).toEqual({ status: 200, body: { latitude: ward.latitude, longitude: ward.longitude } });
  expect(await new Browser(app, db).call('GET', '/places/wards/32000/centre')).toEqual(refused(404, 'not_found'));
});
