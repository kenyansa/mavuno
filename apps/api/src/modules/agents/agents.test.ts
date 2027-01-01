import type { Agent, ConductQueue, Farm, MyTrust, Role } from '@mavuno/shared';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { Browser, newPhone, receiveSms, signedInStaff, testApp, testKeys } from '../../../test/app.ts';
import { testDatabase } from '../../../test/database.ts';
import { WARDS } from '../../../test/harvests.ts';
import { trading, type Trader } from '../../../test/trade.ts';
import { eraseOldIdentities, refreshTrust } from '../trust/index.ts';
import { ussdSecret } from '../ussd/index.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });
const database = await testDatabase();
const { db, owner } = database;
const app = await testApp({ db });
const { person, book } = trading(app, database);
const refused = (status: number, code: string) => expect.objectContaining({ status, body: { error: expect.objectContaining({ code }) as unknown } }) as unknown;
const done = expect.objectContaining({ status: 204 }) as unknown;
const idOf = async (who: Browser) => ((await who.call('GET', '/me')).body as { id: string }).id;

let admin: Browser, support: Browser, agent: Browser, otherAgent: Browser, farAgent: Browser;
const countyOf = async (wardId: number) =>
  (await owner.query<{ id: number }>('SELECT county_id AS id FROM wards JOIN constituencies c ON c.id = constituency_id WHERE wards.id = $1', [wardId])).rows[0]?.id ?? 0;
beforeAll(async () => {
  [admin, support] = [await signedInStaff(app, db, 'admin'), await signedInStaff(app, db, 'support')];
  [agent, otherAgent, farAgent] = [await signedInStaff(app, db, 'agent'), await signedInStaff(app, db, 'agent'), await signedInStaff(app, db, 'agent')];
  const assign = async (who: Browser, wardId: number) =>
    admin.call('PUT', `/admin/agents/${await idOf(who)}/counties`, { countyIds: [await countyOf(wardId)] });
  for (const who of [agent, otherAgent]) expect(await assign(who, WARDS.tulimani)).toEqual(done);
  expect(await assign(farAgent, WARDS.nairobi)).toEqual(done);
});

const signUp = (who: Browser, phone = newPhone(), change = {}) =>
  who.call('POST', '/agent/farmers', { name: 'Mutua Mfano', phone, wardId: WARDS.tulimani, language: 'en', pin: null, rulesAccepted: true, ...change });
const farmsFor = async (who: Browser) => ((await who.call('GET', '/agent/farms')).body as { id: string }[]).map((farm) => farm.id);
const farmOf = async (phone: string) =>
  (await owner.query<{ id: string }>('SELECT farms.id FROM farms JOIN users ON users.id = owner_id WHERE phone = $1', [phone])).rows[0]?.id ?? '';
const verify = (who: Browser, farmId: string, change = {}) => who.call('POST', `/agent/farms/${farmId}/verify`, { how: 'visit', noConflict: true, ...change });

test('only an admin says in which counties an agent works', async () => {
  const id = await idOf(farAgent);
  expect(await agent.call('PUT', `/admin/agents/${id}/counties`, { countyIds: [1] })).toEqual(refused(403, 'not_allowed'));
  expect(await admin.call('PUT', `/admin/agents/${id}/counties`, { countyIds: [99] })).toEqual(refused(400, 'invalid_input'));
  expect(await admin.call('PUT', `/admin/agents/${await idOf(support)}/counties`, { countyIds: [1] })).toEqual(refused(404, 'not_found'));
  const agents = (await admin.call('GET', '/admin/agents')).body as Agent[];
  // The failed try changed nothing.
  expect(agents.find((one) => one.id === id)?.counties).toEqual([{ id: await countyOf(WARDS.nairobi), name: 'Nairobi' }]);
  expect((await agent.call('GET', '/agent/counties')).body).toEqual([expect.objectContaining({ name: 'Makueni' })]);
});

describe('signing up a farmer', () => {
  test('tells them by SMS that it is free, and who to call (rule S2)', async () => {
    const phone = newPhone();
    await receiveSms(db);
    expect((await signUp(agent, phone)).status).toBe(201);
    const [sms, ...more] = await receiveSms(db);
    expect(more).toEqual([]);
    expect(sms).toMatchObject({ phone, text: expect.stringMatching(/free.*Never pay an agent.*0700000000/) as unknown });
    expect(await signUp(agent, phone)).toEqual(refused(409, 'phone_taken'));
  });

  test('only in their own counties, with the rules read out, and without contacts in the name', async () => {
    expect(await signUp(farAgent)).toEqual(refused(403, 'not_your_county'));
    expect(await signUp(agent, newPhone(), { rulesAccepted: false })).toEqual(refused(400, 'invalid_input'));
    expect(await signUp(agent, newPhone(), { name: 'Mutua 0712 345 678' })).toEqual(refused(400, 'contact_details'));
    expect(await signUp(await person('farmer'))).toEqual(refused(403, 'not_allowed'));
  });

  test('the number counts as proven once the farmer signs in, or dials our number', async () => {
    const isProven = async (phone: string) =>
      (await owner.query<{ proven: boolean }>('SELECT phone_verified_at IS NOT NULL AS proven FROM users WHERE phone = $1', [phone])).rows[0]?.proven;
    const [online, byPhone] = [newPhone(), newPhone()];
    for (const phone of [online, byPhone]) await signUp(agent, phone);
    expect([await isProven(online), await isProven(byPhone)]).toEqual([false, false]);
    const farmer = new Browser(app, db, '10.9.0.1');
    expect((await farmer.signIn(online)).body).toMatchObject({ status: 'signed-in' });
    expect((await farmer.call('GET', '/me/farms')).body).toMatchObject([{ place: { county: 'Makueni' }, verified: false }]);
    const screen = await app.inject({
      method: 'POST', url: `/api/ussd/${ussdSecret(testKeys)}`, headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({ sessionId: 'first-call', phoneNumber: byPhone, text: '' }).toString(),
    });
    expect(screen.body).toMatch(/^CON/);
    expect([await isProven(online), await isProven(byPhone)]).toEqual([true, true]);
  });
});

describe('checking a farm', () => {
  test('never by the agent who signed up the farmer (rule S3)', async () => {
    const phone = newPhone();
    await signUp(agent, phone);
    const farmId = await farmOf(phone);
    expect(await farmsFor(agent)).not.toContain(farmId);
    expect(await farmsFor(otherAgent)).toContain(farmId);
    expect(await verify(agent, farmId)).toEqual(refused(403, 'needs_other_person'));
    expect(await agent.call('POST', `/agent/farms/${farmId}/details`, { reason: 'To visit them' })).toEqual(refused(403, 'needs_other_person'));
    expect(await verify(otherAgent, farmId, { noConflict: false })).toEqual(refused(400, 'invalid_input'));
    expect(await verify(otherAgent, farmId)).toEqual(done);
    expect(await verify(otherAgent, farmId)).toEqual(refused(409, 'already_decided'));
    expect(await farmsFor(otherAgent)).not.toContain(farmId);
    // Also if the code had a mistake.
    await expect(owner.query('UPDATE farms SET verified_by = $2 WHERE id = $1', [farmId, await idOf(agent)])).rejects.toThrow('they registered');
  });

  test('only in the agent’s counties. Who and where is opened with a reason (rule S5)', async () => {
    const phone = newPhone();
    await signUp(agent, phone, { pin: { latitude: -1.75, longitude: 37.45 } });
    const farmId = await farmOf(phone);
    const open = (who: Browser, reason = 'To visit them') => who.call('POST', `/agent/farms/${farmId}/details`, { reason });
    expect(await farmsFor(farAgent)).not.toContain(farmId);
    expect(await open(farAgent)).toEqual(refused(404, 'not_found'));
    expect(await verify(farAgent, farmId)).toEqual(refused(404, 'not_found'));
    expect(JSON.stringify((await otherAgent.call('GET', '/agent/farms')).body)).not.toMatch(/Mutua|\+254|37\.45/);
    expect(await open(otherAgent, '')).toEqual(refused(400, 'invalid_input'));
    expect((await open(otherAgent)).body).toEqual({ name: 'Mutua Mfano', phone, pin: { latitude: -1.75, longitude: 37.45 } });
    const { rows } = await owner.query(`SELECT reason FROM audit_log WHERE action = 'farm.details_opened' AND entity_id = $1`, [farmId]);
    expect(rows).toEqual([{ reason: 'To visit them' }]);
  });
});

describe('trust levels', () => {
  const trust = async (who: Browser) => (await who.call('GET', '/me/trust')).body as MyTrust;
  const queue = async () => (await support.call('GET', '/admin/identity')).body as { id: string; userId: string; sameId: boolean }[];
  const checkOf = async ({ id }: Trader) => (await queue()).find((one) => one.userId === id);
  async function pass(who: Trader, idNumber: string, passed = true) {
    expect(await who.call('POST', '/me/identity', { idNumber })).toEqual(done);
    expect(await support.call('POST', `/admin/identity/${(await checkOf(who))?.id}`, { passed })).toEqual(done);
  }

  test('a buyer is verified once their ID is checked, and can try again after a mistake', async () => {
    const buyer = await person('buyer');
    expect(await trust(buyer)).toMatchObject({ level: 'new', identity: 'none', farmVerified: null, needs: { bookings: 10, percent: 90 } });
    expect(await buyer.call('POST', '/me/identity', { idNumber: 'abc' })).toEqual(refused(400, 'invalid_input'));
    await pass(buyer, '10000001', false);
    expect(await trust(buyer)).toMatchObject({ level: 'new', identity: 'failed' });
    await pass(buyer, '10000002');
    expect(await trust(buyer)).toMatchObject({ level: 'verified', identity: 'passed' });
    expect(await buyer.call('POST', '/me/identity', { idNumber: '10000002' })).toEqual(refused(409, 'already_sent'));
  });

  test('a farmer also needs a farm that was checked, and loses the badge when it moves', async () => {
    const farmer = await person('farmer');
    await pass(farmer, '10000003');
    expect(await trust(farmer)).toMatchObject({ level: 'new', identity: 'passed', farmVerified: false });
    await farmer.call('POST', '/me/farms', { name: '', wardId: WARDS.tulimani, pin: null });
    const farmId = await farmOf(farmer.phone);
    await verify(agent, farmId);
    expect(await trust(farmer)).toMatchObject({ level: 'verified', farmVerified: true });
    await farmer.call('PUT', `/me/farms/${farmId}`, { name: '', wardId: WARDS.nairobi, pin: null });
    expect((await farmer.call('GET', '/me/farms')).body as Farm[]).toMatchObject([{ verified: false }]);
    expect(await refreshTrust(db)).toBe(1);
    expect(await refreshTrust(db)).toBe(0);
    expect((await trust(farmer)).level).toBe('new');
  });

  test('trusted after 10 bookings with 90% kept, and not below that', async () => {
    const buyer = await person('buyer');
    await pass(buyer, '10000004');
    const { lotId, handOver } = await book({ buyer });
    await handOver();
    const ended = (count: number, brokenBy: string | null) =>
      owner.query(
        `WITH numbered AS (SELECT lpad((n + (SELECT count(*) FROM orders))::text, 5, '2') AS code FROM generate_series(1, $2::int) AS n),
              placed AS (
                INSERT INTO orders (reference, buyer_id, fee_rate_bps, fee_minimum_cents, deposit_rate_bps)
                SELECT 'MV-' || translate(code, '01', 'AB'), $4, 300, 5000, 1000 FROM numbered RETURNING id)
         INSERT INTO lots (order_id, buyer_id, listing_id, farmer_id, quantity, unit_grams, price_per_unit_cents, deposit_cents, fee_cents,
                           pickup_at, respond_by, accepted_at, status, quantity_collected, handover_code_hash, ended_at, broken_by)
         SELECT placed.id, buyer_id, listing_id, farmer_id, 1, unit_grams, price_per_unit_cents, deposit_cents, fee_cents, pickup_at, respond_by, accepted_at,
                CASE WHEN $3::text IS NULL THEN 'completed' ELSE 'cancelled_by_buyer' END, CASE WHEN $3::text IS NULL THEN 1 END, handover_code_hash, now(), $3
         FROM lots, placed WHERE lots.id = $1`,
        [lotId, count, brokenBy, buyer.id],
      );
    await ended(8, null);
    await refreshTrust(db);
    expect((await trust(buyer)).level).toBe('verified');
    await ended(1, null);
    await refreshTrust(db);
    expect((await trust(buyer)).level).toBe('trusted');
    // 10 of 11 is enough, and 10 of 12 is not.
    await ended(1, 'buyer');
    await refreshTrust(db);
    expect((await trust(buyer)).level).toBe('trusted');
    await ended(1, 'buyer');
    await refreshTrust(db);
    expect((await trust(buyer)).level).toBe('verified');
  });

  test('the same ID in two accounts is flagged, and not refused (rule G1)', async () => {
    const [one, two] = [await person('buyer'), await person('buyer')];
    for (const who of [one, two]) await who.call('POST', '/me/identity', { idNumber: '10000005' });
    expect((await checkOf(two))?.sameId).toBe(true);
    const { flags } = (await support.call('GET', '/admin/conduct')).body as ConductQueue;
    expect(flags).toContainEqual(expect.objectContaining({ kind: 'same_id', userId: two.id, otherUserId: one.id }));
  });

  test('an ID number is erased after 5 years, and the badge stays', async () => {
    const [checked, waiting, recent] = [await person('buyer'), await person('buyer'), await person('buyer')];
    await pass(checked, '10000007');
    await pass(recent, '10000008');
    await waiting.call('POST', '/me/identity', { idNumber: '10000009' });
    const sent = (who: Trader, ago: string) => owner.query('UPDATE identity_checks SET created_at = now() - $2::interval WHERE user_id = $1', [who.id, ago]);
    for (const who of [checked, waiting]) await sent(who, '5 years 1 day');
    await sent(recent, '4 years 11 months');
    expect(await eraseOldIdentities(db)).toBe(2);
    expect(await eraseOldIdentities(db)).toBe(0);
    const { rows } = await owner.query(
      `SELECT user_id, status, num_nonnulls(id_number_encrypted, id_number_hash) AS kept, checked_by IS NOT NULL AS checked
       FROM identity_checks WHERE user_id = ANY($1) ORDER BY id`, [[checked.id, waiting.id, recent.id]]);
    expect(rows).toEqual([
      { user_id: checked.id, status: 'passed', kept: 0, checked: true },
      { user_id: recent.id, status: 'passed', kept: 2, checked: true },
    ]);
    await refreshTrust(db);
    expect(await trust(checked)).toMatchObject({ level: 'verified', identity: 'passed' });
    // Nobody ever looked at it, so it can be sent again.
    expect(await trust(waiting)).toMatchObject({ identity: 'none' });
  });

  test('an ID number is saved encrypted, and opened with a reason', async () => {
    const buyer = await person('buyer', 'Njeri Mfano');
    await buyer.call('POST', '/me/identity', { idNumber: '10000006' });
    const check = await checkOf(buyer);
    const { rows } = await owner.query<{ row: string }>('SELECT identity_checks::text AS row FROM identity_checks WHERE id = $1', [check?.id]);
    expect(rows[0]?.row).not.toContain(Buffer.from('10000006').toString('hex'));
    expect(JSON.stringify(await queue())).not.toMatch(/Njeri|10000006/);
    const open = (who: Browser, reason: string) => who.call('POST', `/admin/identity/${check?.id}/details`, { reason });
    expect(await open(support, '')).toEqual(refused(400, 'invalid_input'));
    expect(await open(agent, 'To look at it')).toEqual(refused(403, 'not_allowed'));
    expect((await open(support, 'To compare the name')).body).toEqual({ name: 'Njeri Mfano', idNumber: '10000006' });
    const log = await owner.query<{ row: string }>('SELECT audit_log::text AS row FROM audit_log WHERE entity_id = $1', [check?.id]);
    expect(log.rows).toHaveLength(2);
    expect(JSON.stringify(log.rows)).not.toContain('10000006');
  });
});

test('staff can neither buy nor sell, whatever their work (rule S1)', async () => {
  for (const role of ['farmer', 'buyer'] satisfies Role[]) {
    await expect(owner.query('INSERT INTO user_roles (user_id, role) VALUES ($1, $2)', [await idOf(agent), role])).rejects.toThrow('Staff may not trade');
  }
  expect(await agent.call('POST', '/me/orders', {})).toEqual(refused(403, 'not_allowed'));
  expect(await agent.call('POST', '/me/listings', {})).toEqual(refused(403, 'not_allowed'));
});
