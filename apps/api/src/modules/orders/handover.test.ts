import { addDays, todayInKenya, type Booking, type Order, type Payout } from '@mavuno/shared';
import { beforeEach, expect, test, vi } from 'vitest';
import { Browser, newPhone, receiveSms, signedInAdmin, testApp, testKeys } from '../../../test/app.ts';
import { testDatabase } from '../../../test/database.ts';
import { addHarvest, WARDS } from '../../../test/harvests.ts';
import { balances, TestMpesa } from '../../../test/mpesa.ts';
import { compareWithMpesa } from '../payments/index.ts';
import { answerLot } from './answer.ts';

vi.setConfig({ testTimeout: 20_000 });
const { db, owner } = await testDatabase();
const app = await testApp({ db });
let mpesa = new TestMpesa(db, owner);
beforeEach(async () => {
  mpesa = new TestMpesa(db, owner);
  await receiveSms(db);
});

let people = 0;
async function person(name: string, role: 'farmer' | 'buyer') {
  const browser = new Browser(app, db, `10.4.0.${(people += 1)}`);
  const phone = newPhone();
  await browser.signUp(phone, { name, roles: [role], wardId: role === 'farmer' ? WARDS.tulimani : WARDS.nairobi, language: 'en' });
  const { id } = (await browser.call('GET', '/me')).body as { id: string };
  return Object.assign(browser, { phone, id });
}

/** 10 of 10 sacks at KES 4,000, paid for: KES 4,000 deposit and 1,200 fee. */
async function booked(days = 8, quantity = 10) {
  const [farmer, buyer] = [await person('Wanjiru Mfano', 'farmer'), await person('Otieno Mfano', 'buyer')];
  const harvest = await addHarvest(owner, {
    product: 'maize-dry', unit: 'sack_90kg', variety: 'White', grams: 90_000, quantity, confirmed: true, priceCents: 400_000,
    from: 0, wardId: WARDS.tulimani, farmerId: farmer.id,
  });
  const { body } = await buyer.call('POST', '/me/orders', {
    wardId: WARDS.nairobi, pickup: { day: addDays(todayInKenya(), days), hour: 9 },
    lots: [{ listingId: harvest.id, quantity: 10, pricePerUnitCents: 400_000 }],
  });
  const { id } = body as { id: string };
  const read = async () => (await buyer.call('GET', `/me/orders/${id}`)).body as Order;
  const lot = async () => {
    const [one] = (await read()).lots;
    if (!one) throw new Error('No lot');
    return one;
  };
  const lotId = (await lot()).id;
  await answerLot(db, testKeys, farmer.id, lotId, true);
  await buyer.call('POST', `/me/orders/${id}/pay`);
  await mpesa.settle();
  await receiveSms(db);
  const listing = async () => {
    const { rows } = await owner.query<{ status: string; bookable: number; held: number; booked: number }>(
      'SELECT status, quantity_bookable AS bookable, quantity_held AS held, quantity_booked AS booked FROM listings WHERE id = $1', [harvest.id]);
    return rows[0];
  };
  const byFarmer = (action: string, payload: object) => farmer.call('POST', `/me/bookings/${lotId}/${action}`, payload);
  const byBuyer = (action: string, payload: object) => buyer.call('POST', `/me/orders/${id}/lots/${lotId}/${action}`, payload);
  /** As if the pickup were this many hours from now. */
  const pickupIn = (hours: number) => owner.query('UPDATE lots SET pickup_at = now() + make_interval(hours => $2) WHERE id = $1', [lotId, hours]);
  return { farmer, buyer, harvest, id, lotId, read, lot, listing, byFarmer, byBuyer, pickupIn };
}
const refused = (status: number, code: string, fields?: string[]) =>
  expect.objectContaining({ status, body: { error: { code, ...(fields ? { fields } : {}) } } }) as unknown;
const done = expect.objectContaining({ status: 204 }) as unknown;
const wrong = (code: string | null) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
const change = (before: Record<string, number>, after: Record<string, number>, account: string) => (after[account] ?? 0) - (before[account] ?? 0);

test('the code completes the lot, and the farmer is paid once', async () => {
  const { farmer, buyer, lot, listing, byFarmer, read } = await booked();
  const before = await balances(owner);
  const { code } = await lot();
  expect(await byFarmer('handover', { code: wrong(code), quantity: 10 })).toEqual(refused(400, 'handover_code_wrong', ['code']));
  const tries = await Promise.all([1, 2, 3].map(() => byFarmer('handover', { code, quantity: 9 })));
  expect(tries.map((one) => one.status).toSorted()).toEqual([204, 409, 409]);
  expect(await read()).toMatchObject({ stage: 'ended', lots: [{ status: 'completed', quantityCollected: 9, code: null }] });
  expect(await listing()).toMatchObject({ status: 'closed' });
  expect((await farmer.call('GET', '/me/earnings')).body).toMatchObject([{ amountCents: 400_000, arrived: false }]);

  await mpesa.settle();
  await mpesa.settle();
  expect(mpesa.sentTo(farmer.phone)).toBe(400_000);
  const after = await balances(owner);
  expect(change(before, after, 'mpesa')).toBe(-400_000);
  expect(change(before, after, 'deposits_held')).toBe(400_000);
  expect(after['owed_to_farmers']).toBeUndefined();
  expect(((await farmer.call('GET', '/me/earnings')).body as Payout[])[0]).toMatchObject({ arrived: true, reference: (await read()).reference });
  const sms = await receiveSms(db);
  expect(sms.map((one) => one.phone).toSorted()).toEqual([farmer.phone, buyer.phone].toSorted());
  expect(sms.find((one) => one.phone === farmer.phone)?.text).toContain('KES 4,000');
});

test('guessing the code is stopped, and staff can help', async () => {
  const { lot, lotId, byFarmer } = await booked();
  const { code } = await lot();
  for (let guess = 0; guess < 5; guess += 1) {
    expect(await byFarmer('handover', { code: wrong(code), quantity: 10 })).toEqual(refused(400, 'handover_code_wrong', ['code']));
  }
  expect(await byFarmer('handover', { code, quantity: 10 })).toEqual(refused(429, 'handover_locked'));
  const admin = await signedInAdmin(app, db);
  expect((await admin.call('GET', '/admin/money')).body).toMatchObject({ lockedLots: [{ id: lotId }] });
  expect(await admin.call('POST', `/admin/lots/${lotId}/unlock`)).toEqual(done);
  expect(await byFarmer('handover', { code, quantity: 10 })).toEqual(done);
  // What was collected and paid is never less than the deposit that was a part of it.
  const other = await booked();
  expect(await other.byFarmer('handover', { code: (await other.lot()).code, quantity: 11 })).toEqual(refused(400, 'invalid_input', ['quantity']));
});

test('a payout waits after a change of number', async () => {
  const { farmer, lot, byFarmer } = await booked();
  await owner.query(`UPDATE users SET payout_phone = '+254711000001', payouts_paused_until = now() + interval '48 hours' WHERE id = $1`, [farmer.id]);
  await byFarmer('handover', { code: (await lot()).code, quantity: 10 });
  expect(await mpesa.round()).toBe(0);
  await owner.query(`UPDATE payouts SET check_at = now() WHERE farmer_id = $1`, [farmer.id]);
  await mpesa.settle();
  expect(mpesa.sentTo('+254711000001')).toBe(400_000);
});

test('the buyer cancels early: the deposit goes back, the fee stays', async () => {
  const { buyer, farmer, byBuyer, read, listing, lot } = await booked();
  const before = await balances(owner);
  expect(await byBuyer('cancel', { refund: false })).toEqual(refused(409, 'lot_changed'));
  expect((await lot()).status).toBe('booked');
  expect(await byBuyer('cancel', { refund: true })).toEqual(done);
  expect(await byBuyer('cancel', { refund: true })).toEqual(refused(409, 'lot_changed'));
  await mpesa.settle();
  expect(mpesa.sentTo(buyer.phone)).toBe(400_000);
  const after = await balances(owner);
  expect(change(before, after, 'mpesa')).toBe(-400_000);
  expect(change(before, after, 'fee_income')).toBe(0);
  expect((await read()).stage).toBe('ended');
  expect(await listing()).toEqual({ status: 'active', bookable: 10, held: 0, booked: 0 });
  expect((await receiveSms(db)).map((one) => one.phone).toSorted()).toEqual([buyer.phone, farmer.phone].toSorted());
});

test('the buyer cancels late: the farmer gets the deposit', async () => {
  const { buyer, farmer, byBuyer, pickupIn } = await booked();
  await pickupIn(47);
  expect(await byBuyer('cancel', { refund: true })).toEqual(refused(409, 'lot_changed'));
  expect(await byBuyer('cancel', { refund: false })).toEqual(done);
  await mpesa.settle();
  expect([mpesa.sentTo(farmer.phone), mpesa.sentTo(buyer.phone)]).toEqual([400_000, 0]);
});

test('the farmer cancels: the buyer gets everything back, and nobody else is offered it', async () => {
  const { buyer, byFarmer, listing, pickupIn, lotId } = await booked();
  await pickupIn(2);
  expect(await byFarmer('cancel', { reason: 'drought' })).toEqual(done);
  await mpesa.settle();
  expect(mpesa.sentTo(buyer.phone)).toBe(520_000);
  expect(await listing()).toEqual({ status: 'active', bookable: 0, held: 0, booked: 0 });
  const { rows } = await owner.query(`SELECT reason FROM audit_log WHERE entity_id = $1 AND to_status = 'cancelled_by_farmer'`, [lotId]);
  expect(rows).toEqual([{ reason: 'drought' }]);
});

test('a smaller harvest shrinks the deposit and the fee with it', async () => {
  const { buyer, farmer, byFarmer, read, lot, listing, pickupIn } = await booked();
  expect(await byFarmer('reduce', { quantity: 10 })).toEqual(refused(400, 'invalid_input', ['quantity']));
  expect(await byFarmer('reduce', { quantity: 7 })).toEqual(done);
  expect(await read()).toMatchObject({ depositCents: 280_000, feeCents: 84_000, lots: [{ quantity: 7, status: 'booked' }] });
  await mpesa.settle();
  expect(mpesa.sentTo(buyer.phone)).toBe(156_000);
  expect(await listing()).toMatchObject({ bookable: 7, booked: 7 });
  await pickupIn(47);
  expect(await byFarmer('reduce', { quantity: 6 })).toEqual(refused(409, 'too_late_to_change'));
  await byFarmer('handover', { code: (await lot()).code, quantity: 7 });
  await mpesa.settle();
  expect(mpesa.sentTo(farmer.phone)).toBe(280_000);
});

test('the buyer moves the pickup, within the days of the harvest', async () => {
  const { farmer, byBuyer, lot, pickupIn } = await booked();
  const day = (days: number) => ({ day: addDays(todayInKenya(), days), hour: 14 });
  expect(await byBuyer('pickup', day(21))).toEqual(refused(400, 'pickup_wrong', ['pickup']));
  expect(await byBuyer('pickup', day(12))).toEqual(done);
  expect((await lot()).pickupAt).toBe(`${day(12).day}T11:00:00.000Z`);
  expect((await receiveSms(db)).map((one) => one.phone)).toEqual([farmer.phone]);
  await pickupIn(47);
  expect(await byBuyer('pickup', day(13))).toEqual(refused(409, 'too_late_to_change'));
});

test('only the two of them, and only their own part', async () => {
  const [one, two] = [await booked(), await booked()];
  for (const [action, body] of [['handover', { code: '000000', quantity: 1 }], ['cancel', { reason: 'other' }], ['reduce', { quantity: 1 }]] as const) {
    expect(await two.farmer.call('POST', `/me/bookings/${one.lotId}/${action}`, body)).toEqual(refused(404, 'not_found'));
    expect(await one.buyer.call('POST', `/me/bookings/${one.lotId}/${action}`, body)).toEqual(refused(403, 'not_allowed'));
  }
  expect(await two.buyer.call('POST', `/me/orders/${one.id}/lots/${one.lotId}/cancel`, { refund: true })).toEqual(refused(404, 'not_found'));
  // A lot of another order, through one's own.
  expect(await two.buyer.call('POST', `/me/orders/${two.id}/lots/${one.lotId}/cancel`, { refund: true })).toEqual(refused(404, 'not_found'));
  for (const url of ['/admin/money']) expect(await one.farmer.call('GET', url)).toEqual(refused(403, 'not_allowed'));
  await one.byFarmer('cancel', { reason: 'other' });
  expect(((await one.farmer.call('GET', '/me/bookings')).body as Booking[])[0]).toMatchObject({ status: 'cancelled_by_farmer', contact: { phone: one.buyer.phone } });
});

test('what M-Pesa refuses stays owed, and staff can send it again, once', async () => {
  const [paid, returned] = [await booked(), await booked()];
  await paid.byFarmer('handover', { code: (await paid.lot()).code, quantity: 10 });
  await returned.byFarmer('cancel', { reason: 'illness' });
  mpesa.outcome = 'failed';
  await mpesa.settle();
  expect(await balances(owner)).toMatchObject({ owed_to_farmers: -400_000, owed_to_buyers: -520_000 });

  const admin = await signedInAdmin(app, db);
  const { body } = await admin.call('GET', '/admin/money');
  const { failed } = body as { failed: { kind: string; id: string }[] };
  expect(failed.map((one) => one.kind).toSorted()).toEqual(['payout', 'refund']);
  expect(JSON.stringify(body)).not.toContain('+254');
  mpesa.outcome = 'succeeded';
  for (const { kind, id } of failed) {
    const again = await Promise.all([1, 2].map(() => admin.call('POST', `/admin/${kind}s/${id}/retry`)));
    expect(again.map((one) => one.status).toSorted()).toEqual([204, 409]);
  }
  await mpesa.settle();
  expect([mpesa.sentTo(paid.farmer.phone), mpesa.sentTo(returned.buyer.phone)]).toEqual([800_000, 1_040_000]);
  const after = await balances(owner);
  expect([after['owed_to_farmers'], after['owed_to_buyers']]).toEqual([undefined, undefined]);
  expect((await admin.call('GET', '/admin/money')).body).toMatchObject({ failed: [] });
});

test('each night our ledger is compared with what M-Pesa says', async () => {
  const today = todayInKenya();
  // Only what this test does.
  await owner.query('TRUNCATE ledger_lines, ledger_entries, payouts, refunds, payments CASCADE');
  const { lot, byFarmer } = await booked();
  await byFarmer('handover', { code: (await lot()).code, quantity: 10 });
  await mpesa.settle();
  expect(await compareWithMpesa(db, mpesa, today)).toEqual([]);

  const [payment, payout] = [...mpesa.taken.values()];
  if (!payment || !payout) throw new Error('Two transfers were made');
  mpesa.taken.set('MVP-STRANGER', { ...payment, ourReference: 'MVP-STRANGER', receipt: 'X1' });
  payment.amountCents -= 100;
  mpesa.taken.delete(payout.ourReference);
  expect(await compareWithMpesa(db, mpesa, today)).toEqual([
    { reference: payment.ourReference, problem: 'not_the_same' },
    { reference: 'MVP-STRANGER', problem: 'not_recorded' },
    { reference: payout.ourReference, problem: 'not_at_mpesa' },
  ]);
  const { rows } = await owner.query('SELECT compared, jsonb_array_length(differences) AS found FROM mpesa_checks');
  expect(rows).toEqual([{ compared: 3, found: 3 }]);
});
