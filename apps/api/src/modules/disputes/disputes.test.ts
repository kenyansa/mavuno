import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addDays, shareOut, todayInKenya, type DisputeQueue, type MyDispute, type MyListing, type Order, type ReportProblem, type StaffDispute } from '@mavuno/shared';
import sharp from 'sharp';
import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { Browser, newPhone, receiveSms, signedInStaff, testApp, testConfig, testKeys } from '../../../test/app.ts';
import { testDatabase } from '../../../test/database.ts';
import { addHarvest, WARDS } from '../../../test/harvests.ts';
import { balances, TestMpesa } from '../../../test/mpesa.ts';
import { answerLot } from '../orders/index.ts';
import { advanceDisputes } from './index.ts';

// Each test signs up several people first, which takes a while on a busy computer.
vi.setConfig({ testTimeout: 20_000, hookTimeout: 60_000 });
const { db, owner } = await testDatabase();
const app = await testApp({ db, config: { ...testConfig, PHOTO_FOLDER: mkdtempSync(join(tmpdir(), 'mavuno-')) } });
let mpesa = new TestMpesa(db, owner);
let staff: [Browser, Browser, Browser];
beforeAll(async () => {
  staff = [await signedInStaff(app, db, 'support'), await signedInStaff(app, db, 'support'), await signedInStaff(app, db, 'admin')];
});
beforeEach(async () => {
  mpesa = new TestMpesa(db, owner);
  await receiveSms(db);
});

let people = 0;
async function person(name: string, role: 'farmer' | 'buyer') {
  const browser = new Browser(app, db, `10.5.0.${(people += 1)}`);
  const phone = newPhone();
  await browser.signUp(phone, { name, roles: [role], wardId: role === 'farmer' ? WARDS.tulimani : WARDS.nairobi, language: 'en' });
  const { id } = (await browser.call('GET', '/me')).body as { id: string };
  return Object.assign(browser, { phone, id });
}

/** A booking of 10 sacks at KES 4,000, by default: KES 4,000 deposit and 1,200 fee. The pickup was some hours ago. */
async function booked({ hoursAgo = 2, quantity = 10 } = {}) {
  const [farmer, buyer] = [await person('Wanjiru Siri', 'farmer'), await person('Otieno Siri', 'buyer')];
  const harvest = await addHarvest(owner, {
    product: 'maize-dry', unit: 'sack_90kg', variety: 'White', grams: 90_000, quantity: 400, confirmed: true, priceCents: 400_000, wardId: WARDS.tulimani, farmerId: farmer.id,
  });
  await owner.query(`UPDATE users SET trust_level = 'trusted' WHERE id = $1`, [buyer.id]);
  const { body } = await buyer.call('POST', '/me/orders', {
    wardId: WARDS.nairobi, pickup: { day: addDays(todayInKenya(), 8), hour: 9 }, lots: [{ listingId: harvest.id, quantity, pricePerUnitCents: 400_000 }],
  });
  const { id } = body as { id: string };
  const order = async () => (await buyer.call('GET', `/me/orders/${id}`)).body as Order;
  const lotId = (await order()).lots[0]?.id ?? '';
  await answerLot(db, testKeys, farmer.id, lotId, true);
  await buyer.call('POST', `/me/orders/${id}/pay`);
  await mpesa.settle();
  await receiveSms(db);
  await owner.query(`UPDATE lots SET pickup_at = now() - make_interval(hours => $2) WHERE id = $1`, [lotId, hoursAgo]);
  const path = `/me/lots/${lotId}/dispute`;
  const report = (who: Browser, kind: ReportProblem['kind'], reason = 'It went wrong') => who.call('POST', path, { kind, reason });
  const see = async (who: Browser) => (await who.call('GET', path)).body as MyDispute;
  const status = async () => (await order()).lots[0]?.status;
  const disputeId = async () => (await owner.query<{ id: string }>('SELECT id FROM disputes WHERE lot_id = $1', [lotId])).rows[0]?.id ?? '';
  return { farmer, buyer, lotId, path, report, see, status, disputeId, order };
}
const decide = async (who: Browser, id: string, outcome: string, farmerShareCents?: number) =>
  who.call('POST', `/admin/disputes/${id}/decision`, { outcome, reason: 'After looking at the photos', ...(farmerShareCents ? { farmerShareCents } : {}) });
const refused = (status: number, code: string) => expect.objectContaining({ status, body: { error: expect.objectContaining({ code }) as unknown } }) as unknown;
const sms = async () => (await receiveSms(db)).map((one) => one.text);
const passes = (lotId: string, column: 'answer_due_at' | 'appeal_until') => owner.query(`UPDATE disputes SET ${column} = now() WHERE lot_id = $1`, [lotId]);
/** What moved since a moment, by account. */
async function sumsSince(before: Record<string, number>) {
  const after = await balances(owner);
  return Object.fromEntries(Object.keys({ ...before, ...after }).map((key): [string, number] => [key, (after[key] ?? 0) - (before[key] ?? 0)]).filter(([, cents]) => cents !== 0));
}

test('from a report to the refund: the money waits until nobody can appeal', async () => {
  const { buyer, farmer, lotId, path, report, see, status, disputeId, order } = await booked();
  expect((await see(buyer)).may).toEqual(['report']);
  const before = await balances(owner);
  expect(await report(buyer, 'not_as_described', 'Half of it was wet')).toMatchObject({ status: 204 });
  expect(await status()).toBe('disputed');
  expect(await sms()).toEqual([expect.stringContaining('a problem was reported')]);

  // Frozen: the code no longer works, and nobody can cancel.
  const code = '123456';
  expect(await farmer.call('POST', `/me/bookings/${lotId}/handover`, { code, quantity: 10 })).toEqual(refused(409, 'lot_changed'));
  expect(await report(farmer, 'other')).toEqual(refused(409, 'lot_changed'));

  expect(await buyer.call('POST', `${path}/answer`, { answer: 'I answer myself' })).toEqual(refused(409, 'dispute_changed'));
  expect((await see(farmer)).may).toEqual(['answer', 'add_photo']);
  expect(await farmer.call('POST', `${path}/answer`, { answer: 'It was dry' })).toMatchObject({ status: 204 });
  const [support] = staff;
  const id = await disputeId();
  expect((await support.call('GET', '/admin/disputes')).body as DisputeQueue).toContainEqual(expect.objectContaining({ id, status: 'waiting_for_decision' }));
  expect(await decide(support, id, 'refunded')).toMatchObject({ status: 204 });
  expect(await sms()).toEqual([
    expect.stringMatching(/Farmer gets KES 0, buyer gets back KES 5,200\. Not fair\? Appeal by/), expect.stringContaining('KES 5,200'),
  ]);
  expect((await see(farmer)).may).toEqual(['accept', 'appeal']);
  expect((await see(farmer)).dispute?.decisions).toMatchObject([{ outcome: 'refunded', farmerCents: 0, buyerCents: 520_000, reason: 'After looking at the photos' }]);

  // Nothing has moved yet.
  await advanceDisputes(db, testKeys);
  await mpesa.settle();
  expect(await sumsSince(before)).toEqual({});
  await passes(lotId, 'appeal_until');
  await Promise.all([advanceDisputes(db, testKeys), advanceDisputes(db, testKeys)]);
  await mpesa.settle();
  expect(await status()).toBe('refunded');
  expect(await sumsSince(before)).toEqual({ mpesa: -520_000, deposits_held: 400_000, fee_income: 120_000 });
  expect(await order()).toMatchObject({ stage: 'ended', depositCents: 0, feeCents: 0 });
  expect((await see(farmer)).may).toEqual([]);
});

test('once both accept a split, each side gets its part at once', async () => {
  const { buyer, farmer, path, report, status, disputeId } = await booked();
  const before = await balances(owner);
  await report(farmer, 'price_pushed');
  await buyer.call('POST', `${path}/answer`, { answer: 'The sacks were small' });
  const id = await disputeId();
  expect(await decide(staff[0], id, 'split')).toEqual(refused(400, 'invalid_input'));
  expect(await decide(staff[0], id, 'split', 400_000)).toEqual(refused(400, 'invalid_input'));
  await decide(staff[0], id, 'split', 300_000);
  expect(await buyer.call('POST', `${path}/accept`)).toMatchObject({ status: 204 });
  expect(await buyer.call('POST', `${path}/accept`)).toEqual(refused(409, 'dispute_changed'));
  expect(await buyer.call('POST', `${path}/appeal`, { reason: 'I changed my mind' })).toEqual(refused(409, 'dispute_changed'));
  expect(await status()).toBe('disputed');
  await farmer.call('POST', `${path}/accept`);
  expect(await status()).toBe('split');
  await mpesa.settle();
  // A quarter of the deposit goes back, and a quarter of the fee with it.
  expect(await sumsSince(before)).toEqual({ mpesa: -430_000, deposits_held: 400_000, fee_income: 30_000 });
});

test('an appeal is decided by someone else, and is final', async () => {
  const { buyer, farmer, path, report, see, status, disputeId } = await booked();
  const before = await balances(owner);
  await report(farmer, 'no_show');
  await buyer.call('POST', `${path}/answer`, { answer: 'The road was flooded' });
  const id = await disputeId();
  const [first, second] = staff;
  await decide(first, id, 'completed');
  await receiveSms(db);
  expect(await buyer.call('POST', `${path}/appeal`, { reason: 'I have proof' })).toMatchObject({ status: 204 });
  expect(await buyer.call('POST', `${path}/appeal`, { reason: 'Again' })).toEqual(refused(409, 'dispute_changed'));
  expect(await sms()).toEqual([expect.stringContaining('the other side has appealed')]);
  // Both may appeal, once each.
  expect((await see(farmer)).may).toEqual(['add_photo', 'appeal']);

  expect(((await first.call('GET', `/admin/disputes/${id}`)).body as StaffDispute).may).toEqual([]);
  expect(await decide(first, id, 'completed')).toEqual(refused(403, 'needs_other_person'));
  expect(((await second.call('GET', `/admin/disputes/${id}`)).body as StaffDispute).may).toEqual(['decide']);
  expect(await decide(second, id, 'refunded')).toMatchObject({ status: 204 });
  expect(await sms()).toContainEqual(expect.stringContaining('This is final.'));
  expect(await status()).toBe('refunded');
  await mpesa.settle();
  expect(await sumsSince(before)).toEqual({ mpesa: -520_000, deposits_held: 400_000, fee_income: 120_000 });
});

test('rule S4: a refund above KES 10,000 needs a second person', async () => {
  const { buyer, farmer, path, report, see, status, disputeId, lotId } = await booked({ quantity: 30 });
  await report(buyer, 'not_there');
  await farmer.call('POST', `${path}/answer`, { answer: 'I was there' });
  const id = await disputeId();
  const [first, second, third] = staff;
  await receiveSms(db);
  await decide(first, id, 'refunded');
  // Nobody outside hears of it before the second person agrees.
  expect(await sms()).toEqual([]);
  expect(await see(buyer)).toMatchObject({ dispute: { status: 'waiting_for_second', decisions: [] }, may: [] });
  const check = (who: Browser, approve: boolean) => who.call('POST', `/admin/disputes/${id}/check`, { approve });
  expect(await check(first, true)).toEqual(refused(403, 'needs_other_person'));
  expect(await check(second, false)).toMatchObject({ status: 204 });
  await decide(first, id, 'refunded');
  expect((await second.call('GET', `/admin/disputes/${id}`)).body).toMatchObject({ may: ['check'], proposed: { outcome: 'refunded' } });
  expect(await check(second, true)).toMatchObject({ status: 204 });
  expect(await sms()).toHaveLength(2);

  // Neither of them may decide the appeal. A third person may, and the one who only agreed may check it.
  await farmer.call('POST', `${path}/appeal`, { reason: 'Please look again' });
  expect(await decide(first, id, 'refunded')).toEqual(refused(403, 'needs_other_person'));
  expect(await decide(second, id, 'refunded')).toEqual(refused(403, 'needs_other_person'));
  await decide(third, id, 'refunded');
  expect(await check(first, true)).toEqual(refused(403, 'needs_other_person'));
  expect(await check(second, true)).toMatchObject({ status: 204 });
  expect(await status()).toBe('refunded');
  const { rows } = await owner.query('SELECT requested_by IS NOT NULL AS asked, approved_by IS NOT NULL AS approved FROM refunds WHERE lot_id = $1', [lotId]);
  expect(rows).toEqual([{ asked: true, approved: true }]);
});

test('the two-person rules hold in the database itself', async () => {
  const { buyer, report, disputeId } = await booked();
  await report(buyer, 'not_there');
  const id = await disputeId();
  const { rows } = await owner.query<{ id: string }>(`SELECT users.id FROM users JOIN user_roles ON user_id = users.id WHERE role = 'support' ORDER BY 1`);
  const [one, two] = rows.map((row) => row.id);
  const add = (round: number, by?: string, checker: string | null = null) =>
    owner.query(
      `INSERT INTO dispute_decisions (dispute_id, round, outcome, farmer_share_cents, reason, decided_by, needs_check, checked_by, check_result)
       VALUES ($1, $2, 'refunded', 0, 'x', $3, $4::uuid IS NOT NULL, $4, CASE WHEN $4::uuid IS NULL THEN NULL ELSE 'approved' END)`, [id, round, by, checker]);
  await expect(add(1, one, one)).rejects.toThrow('dispute_decisions_two_people');
  await add(1, one, two);
  await expect(add(1, two)).rejects.toThrow('dispute_decisions_one_each_round');
  await expect(add(2, one)).rejects.toThrow('different person');
  await expect(add(2, two)).rejects.toThrow('different person');
});

test('the other side does not answer in time: support decides without them, but late words still count', async () => {
  const { buyer, farmer, lotId, path, report, see, disputeId } = await booked();
  await report(buyer, 'not_there');
  const id = await disputeId();
  expect(await decide(staff[0], id, 'refunded')).toEqual(refused(409, 'dispute_changed'));
  await advanceDisputes(db, testKeys);
  expect((await see(buyer)).dispute?.status).toBe('waiting_for_answer');
  await passes(lotId, 'answer_due_at');
  await advanceDisputes(db, testKeys);
  expect((await see(buyer)).dispute?.status).toBe('waiting_for_decision');
  expect(await farmer.call('POST', `${path}/answer`, { answer: 'My phone was off' })).toMatchObject({ status: 204 });
  expect((await see(buyer)).dispute?.answer).toBe('My phone was off');
});

test('nobody says anything: both are asked once, and then support takes it', async () => {
  const silent = await booked({ hoursAgo: 25 });
  const recent = await booked({ hoursAgo: 23 });
  await Promise.all([advanceDisputes(db, testKeys), advanceDisputes(db, testKeys)]);
  expect((await sms()).toSorted()).toEqual([expect.stringContaining('did the buyer collect'), expect.stringContaining('did you collect')]);
  await owner.query(`UPDATE lots SET pickup_asked_at = now() - interval '47 hours' WHERE id = $1`, [silent.lotId]);
  await advanceDisputes(db, testKeys);
  expect(await silent.status()).toBe('booked');
  await owner.query(`UPDATE lots SET pickup_asked_at = now() - interval '48 hours' WHERE id = $1`, [silent.lotId]);
  await advanceDisputes(db, testKeys);
  expect(await silent.status()).toBe('disputed');
  expect(await silent.see(silent.buyer)).toMatchObject({ dispute: { kind: 'no_answer', openedBy: null, status: 'waiting_for_decision' } });
  expect(await sms()).toHaveLength(2);
  expect(await recent.status()).toBe('booked');
});

test('who may report what, and when', async () => {
  const early = await booked({ hoursAgo: -7 });
  expect((await early.see(early.buyer)).may).toEqual([]);
  expect(await early.report(early.buyer, 'not_there')).toEqual(refused(409, 'too_early_to_report'));
  const { buyer, farmer, path, report } = await booked({ hoursAgo: -5 });
  expect(await report(buyer, 'no_show')).toEqual(refused(400, 'invalid_input'));
  expect(await buyer.call('POST', path, { kind: 'no_answer', reason: 'x' })).toEqual(refused(400, 'invalid_input'));
  const stranger = early.buyer;
  expect(await report(stranger, 'not_there')).toEqual(refused(404, 'not_found'));
  expect(await stranger.call('GET', path)).toEqual(refused(404, 'not_found'));
  // Two reports at the same moment: one dispute.
  const both = await Promise.all([report(buyer, 'not_there'), report(farmer, 'no_show')]);
  expect(both.map((one) => one.status).toSorted()).toEqual([204, 409]);
  for (const who of [buyer, farmer]) expect(await who.call('GET', '/admin/disputes')).toEqual(refused(403, 'not_allowed'));
});

test('photos are for the two sides and for staff only', async () => {
  const { buyer, farmer, path, report, see, disputeId } = await booked();
  const stranger = await person('Mutua Siri', 'buyer');
  await report(buyer, 'not_as_described');
  const picture = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#a52' } }).jpeg().toBuffer();
  const send = (who: Browser) => who.call('POST', `${path}/photos`, picture, { 'content-type': 'image/jpeg' });
  const { id: photoId } = (await send(buyer)).body as { id: string };
  for (let count = 0; count < 3; count += 1) expect((await send(buyer)).status).toBe(201);
  expect(await send(buyer)).toEqual(refused(409, 'too_many_photos'));
  expect((await send(farmer)).status).toBe(201);
  expect(await send(stranger)).toEqual(refused(404, 'not_found'));
  expect((await see(farmer)).dispute?.photos.map((one) => one.by)).toEqual(['buyer', 'buyer', 'buyer', 'buyer', 'farmer']);
  expect((await farmer.download(`${path}/photos/${photoId}`)).headers['content-type']).toBe('image/webp');
  expect((await stranger.download(`${path}/photos/${photoId}`)).status).toBe(404);
  const id = await disputeId();
  expect((await staff[0].download(`/admin/disputes/${id}/photos/${photoId}`)).status).toBe(200);
});

test('staff see sides, not people', async () => {
  const { buyer, farmer, report, disputeId } = await booked();
  await report(buyer, 'price_changed');
  const body = JSON.stringify((await staff[0].call('GET', `/admin/disputes/${await disputeId()}`)).body);
  expect(body).not.toMatch(/Siri|2547/);
  for (const who of [buyer, farmer]) expect(body).not.toContain(who.id);
});

test('whatever the share, no shilling is lost or made', () => {
  for (let depositCents = 100; depositCents <= 90_000; depositCents += 700) {
    for (const feeCents of [0, 5000, 12_300]) {
      for (const farmer of [0, 100, Math.floor(depositCents / 300) * 100, depositCents]) {
        const { farmerCents, depositBack, feeBack, buyerCents } = shareOut({ depositCents, feeCents }, farmer);
        expect(farmerCents + depositBack).toBe(depositCents);
        expect(feeBack % 100).toBe(0);
        expect(feeBack).toBeGreaterThanOrEqual(0);
        expect(feeBack).toBeLessThanOrEqual(feeCents);
        expect(buyerCents).toBe(depositBack + feeBack);
      }
    }
  }
});

test('rule B3: a buyer who pushed the price loses the deposit to the farmer', async () => {
  const { buyer, farmer, lotId, path, report, status, disputeId } = await booked();
  const before = await balances(owner);
  await report(farmer, 'price_pushed', 'They wanted to pay half');
  await buyer.call('POST', `${path}/answer`, { answer: 'It was too much' });
  await decide(staff[0], await disputeId(), 'completed');
  await passes(lotId, 'appeal_until');
  await advanceDisputes(db, testKeys);
  await mpesa.settle();
  expect(await status()).toBe('completed');
  expect(mpesa.sentTo(farmer.phone)).toBe(400_000);
  // The fee stays, and the buyer gets nothing back.
  expect(await sumsSince(before)).toEqual({ mpesa: -400_000, deposits_held: 400_000 });
  expect((await owner.query('SELECT broken_by FROM lots WHERE id = $1', [lotId])).rows).toEqual([{ broken_by: 'buyer' }]);
});

test('rule F4: a new price is for new orders, and asking for more brings a full refund', async () => {
  const { buyer, farmer, lotId, path, report, status, disputeId, order } = await booked({ hoursAgo: -8 * 24 });
  const { rows } = await owner.query<{ id: string }>('SELECT listing_id AS id FROM lots WHERE id = $1', [lotId]);
  const url = `/me/listings/${rows[0]?.id}`;
  const listing = (await farmer.call('GET', url)).body as MyListing;
  const change = { ...listing, quantity: listing.quantityEstimated, pricePerUnitCents: 480_000, answers: { drying: 'sun' } };
  expect(await farmer.call('PUT', url, change)).toMatchObject({ status: 204 });
  expect((await farmer.call('GET', url)).body).toMatchObject({ pricePerUnitCents: 480_000 });
  expect((await order()).lots).toMatchObject([{ pricePerUnitCents: 400_000 }]);

  await owner.query(`UPDATE lots SET pickup_at = now() - interval '2 hours' WHERE id = $1`, [lotId]);
  await report(buyer, 'price_changed', 'They asked for KES 4,800');
  await farmer.call('POST', `${path}/answer`, { answer: 'Prices went up' });
  await decide(staff[0], await disputeId(), 'refunded');
  await passes(lotId, 'appeal_until');
  await advanceDisputes(db, testKeys);
  await mpesa.settle();
  expect(await status()).toBe('refunded');
  expect(mpesa.sentTo(buyer.phone)).toBe(520_000);
  expect((await owner.query('SELECT broken_by FROM lots WHERE id = $1', [lotId])).rows).toEqual([{ broken_by: 'farmer' }]);
});
