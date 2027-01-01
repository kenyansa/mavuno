import { consequenceOf, type ConductQueue, type GiveStrike, type MyStanding, type PersonPage } from '@mavuno/shared';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { receiveSms, signedInStaff, testApp, type Browser } from '../../../test/app.ts';
import { testDatabase } from '../../../test/database.ts';
import { addHarvest, WARDS } from '../../../test/harvests.ts';
import { trading, type Trader } from '../../../test/trade.ts';
import { oftenCancel, repeatedPairs } from '../orders/index.ts';
import { neverAccept } from '../requests/index.ts';
import { endLimits, raiseFlags } from './index.ts';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });
const database = await testDatabase();
const { db, owner } = database;
const app = await testApp({ db });
const { book, person } = trading(app, database);
let support: Browser, otherSupport: Browser, admin: Browser, otherAdmin: Browser;
beforeAll(async () => {
  support = await signedInStaff(app, db, 'support');
  otherSupport = await signedInStaff(app, db, 'support');
  admin = await signedInStaff(app, db, 'admin');
  otherAdmin = await signedInStaff(app, db, 'admin');
});
const refused = (status: number, code: string) => expect.objectContaining({ status, body: { error: expect.objectContaining({ code }) as unknown } }) as unknown;
const done = expect.objectContaining({ status: 204 }) as unknown;
const standing = async (who: Browser) => (await who.call('GET', '/me/standing')).body as MyStanding;
const page = async (id: string, staff = support) => (await staff.call('GET', `/admin/people/${id}`)).body as PersonPage;
const queue = async () => (await support.call('GET', '/admin/conduct')).body as ConductQueue;
/** Gives a strike that brings whatever the page says it would. */
async function strike(staff: Browser, { id }: Trader, severity: GiveStrike['severity'], change: Partial<GiveStrike> = {}) {
  const { next } = await page(id);
  return staff.call('POST', `/admin/people/${id}/strikes`, { severity, rule: 'F4', reason: 'Asked for more at the gate', consequence: next[severity], ...change });
}
const draft = (who: Browser) => who.call('POST', '/me/listings', {});

describe('consequences', () => {
  test('are the ones in the rules', () => {
    const three = (severity: GiveStrike['severity']) => [0, 1, 2, 3].map((before) => consequenceOf(severity, before));
    expect(three('minor')).toEqual(['warning', 'limited', 'suspended', 'suspended']);
    expect(three('serious')).toEqual(['strike', 'suspended', 'banned', 'banned']);
    expect(three('severe')).toEqual(['suspended', 'suspended', 'suspended', 'suspended']);
  });

  test('minor: a warning, then a limit of 7 days, then a suspension by an admin', async () => {
    const { farmer, buyer, harvest } = await book();
    await receiveSms(db);
    expect(await strike(support, farmer, 'minor', { rule: 'G4' })).toEqual(done);
    expect(await standing(farmer)).toMatchObject({ standing: 'active', strikes: [{ rule: 'G4', consequence: 'warning', state: 'counts' }] });
    expect((await receiveSms(db)).map((one) => one.text)).toEqual([expect.stringContaining('you broke rule G4. This is a warning')]);

    expect(await strike(support, farmer, 'minor')).toEqual(done);
    const { standing: now, until } = await standing(farmer);
    expect(now).toBe('limited');
    expect(Date.parse(until ?? '') - Date.now()).toBeGreaterThan(6.9 * 24 * 3_600_000);
    expect(Date.parse(until ?? '') - Date.now()).toBeLessThanOrEqual(7 * 24 * 3_600_000);
    expect((await farmer.call('GET', '/me')).body).toMatchObject({ standing: 'limited' });
    // What is listed already goes on.
    expect((await buyer.call('GET', `/listings/${harvest.id}`)).status).toBe(200);

    expect(await strike(support, farmer, 'minor')).toEqual(refused(403, 'needs_admin'));
    expect(await strike(admin, farmer, 'minor')).toEqual(done);
    expect((await standing(farmer)).standing).toBe('suspended');
    expect((await buyer.call('GET', `/listings/${harvest.id}`)).status).toBe(404);
  });

  test('a limited person can begin nothing new, in any way', async () => {
    const { farmer, buyer, harvest } = await book();
    for (const who of [farmer, buyer]) for (const _ of [1, 2]) await strike(support, who, 'minor');
    const { rows } = await owner.query<Record<string, unknown>>('SELECT * FROM listings WHERE id = $1', [harvest.id]);
    const [one] = rows;
    const day = (value: unknown) => (value instanceof Date ? value.toLocaleDateString('sv') : value);
    const listing = {
      farmId: one?.farm_id, productId: one?.product_id, varietyId: one?.variety_id, varietyNote: null, unitId: one?.unit_id, unitGrams: 90_000,
      pricePerUnitCents: 400_000, quantity: 5, harvestFrom: day(one?.harvest_from), harvestTo: day(one?.harvest_to), lastPickupDate: day(one?.last_pickup_date),
      answers: one?.answers, notes: '',
    };
    expect(await farmer.call('POST', '/me/listings', listing)).toEqual(refused(403, 'account_limited'));
    const saved = await addHarvest(owner, { product: 'maize-dry', unit: 'sack_90kg', variety: 'White', grams: 90_000, quantity: 5, priceCents: 400_000, wardId: WARDS.tulimani, farmerId: farmer.id, status: 'draft' });
    expect(await farmer.call('POST', `/me/listings/${saved.id}/publish`, { declared: true })).toEqual(refused(403, 'account_limited'));
    expect(
      await buyer.call('POST', '/me/orders', {
        wardId: WARDS.nairobi, pickup: { day: listing.lastPickupDate, hour: 9 }, lots: [{ listingId: harvest.id, quantity: 1, pricePerUnitCents: 400_000 }],
      }),
    ).toEqual(refused(403, 'account_limited'));
    expect(
      await buyer.call('POST', '/me/requests', {
        productId: one?.product_id, varietyId: null, unitId: one?.unit_id, quantity: 5, wardId: WARDS.nairobi,
        neededFrom: listing.lastPickupDate, neededBy: listing.lastPickupDate, maxPricePerUnitCents: null, notes: '',
      }),
    ).toEqual(refused(403, 'account_limited'));
  });

  test('serious: a strike, then a suspension, then a ban. What was agreed can still be finished', async () => {
    const { farmer, handOver, lotId } = await book();
    expect(await strike(support, farmer, 'serious', { lotId })).toEqual(done);
    expect((await standing(farmer)).standing).toBe('active');
    expect(await strike(admin, farmer, 'serious')).toEqual(done);
    expect(await standing(farmer)).toMatchObject({ standing: 'suspended', until: expect.any(String) as unknown });
    // Signing in again works too, or nobody could read why and appeal.
    expect((await farmer.signIn(farmer.phone)).status).toBe(200);
    expect(await draft(farmer)).toEqual(refused(403, 'account_blocked'));
    expect(await farmer.call('GET', '/requests')).toEqual(refused(403, 'account_blocked'));
    expect(await handOver()).toEqual(done);
    expect(await strike(admin, farmer, 'serious')).toEqual(done);
    expect(await standing(farmer)).toMatchObject({ standing: 'banned', until: null });
  });

  test('severe: suspended at once, and banned only after a second admin has looked', async () => {
    const buyer = await person('buyer');
    expect(await strike(support, buyer, 'severe')).toEqual(refused(403, 'needs_admin'));
    expect(await strike(admin, buyer, 'severe', { rule: 'G6' })).toEqual(done);
    const [given] = (await standing(buyer)).strikes;
    expect(await standing(buyer)).toMatchObject({ standing: 'suspended', until: null });
    const path = `/admin/strikes/${given?.id}/review`;
    expect((await queue()).waiting).toContainEqual(expect.objectContaining({ strikeId: given?.id, why: 'review' }));
    expect((await page(buyer.id, admin)).strikes[0]?.may).toEqual([]);
    expect((await page(buyer.id, otherAdmin)).strikes[0]?.may).toEqual(['review']);
    expect(await admin.call('POST', path, { ban: true })).toEqual(refused(403, 'needs_other_person'));
    expect(await support.call('POST', path, { ban: true })).toEqual(refused(403, 'not_allowed'));
    expect(await otherAdmin.call('POST', path, { ban: true })).toEqual(done);
    expect((await standing(buyer)).standing).toBe('banned');
    expect(await otherAdmin.call('POST', path, { ban: false })).toEqual(refused(409, 'already_decided'));
  });

  test('a strike no longer counts after 6 months, and a limit ends by itself', async () => {
    const buyer = await person('buyer');
    for (const _ of [1, 2]) await strike(support, buyer, 'minor');
    await owner.query(`UPDATE users SET status_until = now() WHERE id = $1`, [buyer.id]);
    await owner.query(`UPDATE strikes SET until = now() WHERE user_id = $1 AND until IS NOT NULL`, [buyer.id]);
    // At once, also before the timer.
    expect((await standing(buyer)).standing).toBe('active');
    expect(await endLimits(db)).toBe(1);
    expect(await endLimits(db)).toBe(0);
    expect((await page(buyer.id)).next.minor).toBe('suspended');
    const { rows } = await owner.query<{ right: boolean }>(`SELECT bool_and(expires_at = created_at + interval '6 months') AS right FROM strikes WHERE user_id = $1`, [buyer.id]);
    expect(rows[0]?.right).toBe(true);
    await owner.query(`UPDATE strikes SET expires_at = now() WHERE user_id = $1`, [buyer.id]);
    expect((await page(buyer.id)).next.minor).toBe('warning');
  });

  test('an honest reason, reported early, brings no strike', async () => {
    const { farmer, lotId, pickupIn } = await book();
    await pickupIn(72);
    expect(await farmer.call('POST', `/me/bookings/${lotId}/cancel`, { reason: 'flood' })).toEqual(done);
    expect(await strike(support, farmer, 'serious', { rule: 'F3', lotId })).toEqual(refused(409, 'honest_reason'));
  });

  test('two strikes at the same moment count each other', async () => {
    const buyer = await person('buyer');
    // Both have seen a page that says "warning", before either of them sends it.
    const tries = await Promise.all([support, otherSupport].map((who) => strike(who, buyer, 'minor', { consequence: 'warning' })));
    expect(tries.map((one) => one.status).toSorted()).toEqual([204, 409]);
  });

  test('nobody gives a strike to staff, or to someone who is not there', async () => {
    const { rows } = await owner.query<{ id: string }>(`SELECT user_id AS id FROM user_roles WHERE role = 'support' LIMIT 1`);
    for (const id of [rows[0]?.id, crypto.randomUUID()]) expect((await support.call('GET', `/admin/people/${id}`)).status).toBe(404);
    const buyer = await person('buyer');
    for (const url of ['/admin/conduct', `/admin/people/${buyer.id}`]) expect(await buyer.call('GET', url)).toEqual(refused(403, 'not_allowed'));
  });
});

describe('appeals', () => {
  test('once, within 14 days, and decided by someone else, who can take the strike back', async () => {
    const farmer = await person('farmer');
    await strike(support, farmer, 'serious');
    await strike(admin, farmer, 'serious');
    const [second, first] = (await standing(farmer)).strikes;
    const days = (Date.parse(second?.appealUntil ?? '') - Date.now()) / (24 * 3_600_000);
    expect(days).toBeGreaterThan(13.9);
    expect(days).toBeLessThanOrEqual(14);
    const appeal = (id = second?.id, who: Browser = farmer) => who.call('POST', `/me/strikes/${id}/appeal`, { reason: 'I never asked for more' });
    expect(await appeal(second?.id, await person('farmer'))).toEqual(refused(404, 'not_found'));
    expect(await appeal()).toEqual(done);
    expect(await appeal()).toEqual(refused(409, 'appeal_closed'));
    await owner.query(`UPDATE strikes SET created_at = now() - interval '14 days' WHERE id = $1`, [first?.id]);
    expect(await appeal(first?.id)).toEqual(refused(409, 'appeal_closed'));

    expect((await queue()).waiting).toContainEqual(expect.objectContaining({ strikeId: second?.id, why: 'appeal' }));
    const decide = (who: Browser, remove: boolean) => who.call('POST', `/admin/strikes/${second?.id}/appeal`, { remove, answer: 'The price was in the order' });
    expect((await page(farmer.id, admin)).strikes[0]?.may).toEqual([]);
    expect(await decide(admin, true)).toEqual(refused(403, 'needs_other_person'));
    expect((await standing(farmer)).standing).toBe('suspended');
    await receiveSms(db);
    expect(await decide(otherSupport, true)).toEqual(done);
    expect(await decide(otherSupport, false)).toEqual(refused(409, 'already_decided'));
    expect(await standing(farmer)).toMatchObject({ standing: 'active', strikes: [{ state: 'removed', appeal: { outcome: 'removed' } }, { state: 'counts' }] });
    expect((await receiveSms(db)).map((one) => one.text)).toEqual([expect.stringContaining('took back')]);
    // The next one is the second again, and not the third.
    expect((await page(farmer.id)).next.serious).toBe('suspended');
  });

  test('taking one back does not free someone whom another one holds', async () => {
    const farmer = await person('farmer');
    await strike(admin, farmer, 'severe');
    for (const _ of [1, 2]) await strike(support, farmer, 'minor');
    const minor = (await standing(farmer)).strikes[0];
    await farmer.call('POST', `/me/strikes/${minor?.id}/appeal`, { reason: 'No' });
    await otherSupport.call('POST', `/admin/strikes/${minor?.id}/appeal`, { remove: true, answer: 'Right' });
    expect((await standing(farmer)).standing).toBe('suspended');
  });

  test('the database itself refuses the same person twice', async () => {
    const buyer = await person('buyer');
    await strike(support, buyer, 'minor');
    const [given] = (await standing(buyer)).strikes;
    await buyer.call('POST', `/me/strikes/${given?.id}/appeal`, { reason: 'No' });
    await expect(
      owner.query(`UPDATE strike_appeals SET outcome = 'upheld', answer = 'x', decided_by = given_by, decided_at = now() WHERE strike_id = $1`, [given?.id]),
    ).rejects.toThrow('strike_appeals_other_person');
    await expect(owner.query('UPDATE strikes SET reviewed_by = given_by WHERE id = $1', [given?.id])).rejects.toThrow('strikes_two_people');
  });
});

describe('reports', () => {
  test('about the other side of a booking, and staff do not see who sent it (rule G6)', async () => {
    const { farmer, buyer, lotId } = await book();
    const report = (who: Browser) => who.call('POST', '/me/reports', { lotId, kind: 'abuse', text: 'They shouted at me' });
    expect(await report(await person('buyer'))).toEqual(refused(404, 'not_found'));
    expect(await report(buyer)).toEqual(done);
    expect(await report(buyer)).toEqual(refused(409, 'already_reported'));
    const sent = (await queue()).reports.find((one) => one.lotId === lotId);
    expect(sent).toMatchObject({ kind: 'abuse', reportedId: farmer.id });
    expect(JSON.stringify(sent)).not.toContain(buyer.id);
    expect(await support.call('POST', `/admin/reports/${sent?.id}`, { result: 'acted_on' })).toEqual(done);
    expect(await support.call('POST', `/admin/reports/${sent?.id}`, { result: 'dismissed' })).toEqual(refused(409, 'already_decided'));
    expect((await page(farmer.id)).reports).toMatchObject([{ status: 'acted_on' }]);
  });

  test('unsafe food disappears at once, and comes back when every report was wrong (rule F7)', async () => {
    const { farmer, buyer, harvest } = await book();
    const other = await person('buyer');
    const report = (who: Browser) => who.call('POST', '/me/reports', { listingId: harvest.id, kind: 'unsafe_food', text: 'There is mould' });
    const seen = async () => (await buyer.call('GET', `/listings/${harvest.id}`)).status;
    expect(await report(farmer)).toEqual(refused(409, 'own_harvest'));
    await receiveSms(db);
    expect(await report(buyer)).toEqual(done);
    expect(await seen()).toBe(404);
    expect((await farmer.call('GET', `/me/listings/${harvest.id}`)).body).toMatchObject({ isHidden: true });
    expect((await receiveSms(db)).map((one) => one.text)).toEqual([expect.stringContaining('may not be safe to eat')]);
    expect(await report(other)).toEqual(done);
    expect(await receiveSms(db)).toEqual([]);
    const ids = (await queue()).reports.filter((one) => one.listingId === harvest.id).map((one) => one.id);
    expect(ids).toHaveLength(2);
    await support.call('POST', `/admin/reports/${ids[0]}`, { result: 'dismissed' });
    expect(await seen()).toBe(404);
    await support.call('POST', `/admin/reports/${ids[1]}`, { result: 'dismissed' });
    expect(await seen()).toBe(200);
  });

  test('so does food that a buyer found unsafe at the pickup', async () => {
    const { buyer, lotId, harvest, pickupIn } = await book();
    await pickupIn(-1);
    expect(await buyer.call('POST', `/me/lots/${lotId}/dispute`, { kind: 'unsafe', reason: 'It smells of spray' })).toEqual(done);
    expect((await buyer.call('GET', `/listings/${harvest.id}`)).status).toBe(404);
    expect((await queue()).reports).toContainEqual(expect.objectContaining({ lotId, kind: 'unsafe_food' }));
  });

  test('only so many in a day', async () => {
    const { buyer, lotId } = await book();
    await owner.query(`UPDATE settings SET value = '1' WHERE key = 'reports_per_day'`);
    const send = (kind: string) => buyer.call('POST', '/me/reports', { lotId, kind, text: 'Look at this' });
    const tries = await Promise.all(['abuse', 'other', 'trade_outside'].map(send));
    await owner.query(`UPDATE settings SET value = '10' WHERE key = 'reports_per_day'`);
    expect(tries.map((one) => one.status).toSorted()).toEqual([204, 429, 429]);
  });
});

test('from a booking, staff can go on to either of its two people', async () => {
  const { buyer, farmer, lotId } = await book();
  const open = (who: Browser, side: string, id = lotId) => who.call('GET', `/admin/lots/${id}/people/${side}`);
  expect((await open(support, 'buyer')).body).toEqual({ id: buyer.id });
  expect((await open(support, 'farmer')).body).toEqual({ id: farmer.id });
  expect(await open(support, 'farmer', crypto.randomUUID())).toEqual(refused(404, 'not_found'));
  expect(await open(buyer, 'farmer')).toEqual(refused(403, 'not_allowed'));
});

test('personal details are opened with a reason, and every look is written down (rule S5)', async () => {
  const buyer = await person('buyer', 'Achieng Mfano');
  expect(JSON.stringify(await page(buyer.id))).not.toMatch(/Achieng|\+254/);
  const open = (reason: string) => support.call('POST', `/admin/people/${buyer.id}/details`, { reason });
  expect(await open(' ')).toEqual(refused(400, 'invalid_input'));
  expect((await open('They called about an order')).body).toEqual({ name: 'Achieng Mfano', businessName: null, phone: buyer.phone });
  const { rows } = await owner.query(`SELECT reason FROM audit_log WHERE action = 'user.details_opened' AND entity_id = $1`, [buyer.id]);
  expect(rows).toEqual([{ reason: 'They called about an order' }]);
});

describe('flags', () => {
  const look = () => raiseFlags(db, { repeatedPairs, oftenCancel, neverAccept });
  const kinds = async (id: string) => (await page(id)).flags.map((one) => one.kind);

  test('one payout number for two accounts (rule G1), raised once, and not again after staff looked', async () => {
    const [one, two] = [await person('farmer'), await person('farmer')];
    await owner.query('UPDATE users SET payout_phone = $2 WHERE id = $1', [one.id, two.phone]);
    await look();
    await look();
    expect(await kinds(one.id)).toEqual(['same_payout_phone']);
    const [flag] = (await page(one.id)).flags;
    expect(await support.call('POST', `/admin/flags/${flag?.id}`, { result: 'dismissed' })).toEqual(done);
    await look();
    expect((await page(one.id)).flags).toMatchObject([{ status: 'dismissed' }]);
    // A flag is a question. It changes nothing for the person.
    expect((await standing(one)).standing).toBe('active');
  });

  test('the same two people again and again (rule G3), and many cancellations after the numbers were shared (rule G5)', async () => {
    await owner.query(`UPDATE settings SET value = '2' WHERE key IN ('flag_pair_orders', 'flag_cancellations')`);
    const [farmer, buyer] = [await person('farmer'), await person('buyer')];
    await (await book({ farmer, buyer })).handOver();
    await look();
    expect(await kinds(buyer.id)).toEqual([]);
    await (await book({ farmer, buyer })).handOver();
    const leaver = await person('buyer');
    for (const _ of [1, 2]) {
      const { orderId, lotId } = await book({ buyer: leaver });
      expect(await leaver.call('POST', `/me/orders/${orderId}/lots/${lotId}/cancel`, { refund: true })).toEqual(done);
    }
    await look();
    await owner.query(`UPDATE settings SET value = CASE key WHEN 'flag_pair_orders' THEN '5'::jsonb ELSE '3'::jsonb END WHERE key IN ('flag_pair_orders', 'flag_cancellations')`);
    expect((await page(buyer.id)).flags).toMatchObject([{ kind: 'repeat_pair', otherUserId: farmer.id, times: 2 }]);
    expect(await kinds(leaver.id)).toEqual(['cancels_after_contact']);
  });

  test('a buyer who takes none of the offers (rule B5), and copied photos (rule F8)', async () => {
    const [buyer, fair, first, copier] = [await person('buyer'), await person('buyer'), await person('farmer'), await person('farmer')];
    const harvest = (farmerId: string) =>
      addHarvest(owner, { product: 'maize-dry', unit: 'sack_90kg', variety: 'White', grams: 90_000, quantity: 5, priceCents: 400_000, wardId: WARDS.tulimani, farmerId });
    const [original, copy] = [await harvest(first.id), await harvest(copier.id)];
    const ask = (buyerId: string, statuses: string[]) =>
      owner.query(
        `WITH asked AS (
           INSERT INTO requests (buyer_id, product_id, unit_id, quantity, ward_id, needed_from, needed_by, status)
           SELECT $1, product_id, unit_id, 1, $3, current_date, current_date, one FROM listings, unnest($4::text[]) AS one WHERE listings.id = $2 RETURNING id, status)
         INSERT INTO offers (request_id, listing_id, farmer_id, quantity, price_per_unit_cents, status)
         SELECT asked.id, $2, farmer_id, 1, 1000, CASE asked.status WHEN 'fulfilled' THEN 'accepted' ELSE 'declined' END FROM asked, listings WHERE listings.id = $2`,
        [buyerId, original.id, WARDS.nairobi, statuses],
      );
    await ask(buyer.id, Array<string>(5).fill('withdrawn'));
    await ask(fair.id, [...Array<string>(5).fill('expired'), 'fulfilled']);
    for (const { id } of [original, copy]) {
      await owner.query(`INSERT INTO listing_photos (listing_id, position, storage_key, content_hash) VALUES ($1, 1, gen_random_uuid(), '\\x0102030405060708')`, [id]);
    }
    await look();
    expect((await page(buyer.id)).flags).toMatchObject([{ kind: 'never_accepts', times: 5 }]);
    expect(await kinds(fair.id)).toEqual([]);
    expect((await page(copier.id)).flags).toMatchObject([{ kind: 'copied_photo', userId: copier.id, otherUserId: first.id }]);
  });
});
