import { addDays, todayInKenya, type Booking, type Order } from '@mavuno/shared';
import { beforeEach, expect, test, vi } from 'vitest';
import { Browser, newPhone, receiveSms, testApp, testKeys } from '../../../test/app.ts';
import { testDatabase } from '../../../test/database.ts';
import { addHarvest, WARDS } from '../../../test/harvests.ts';
import { balances, TestMpesa } from '../../../test/mpesa.ts';
import { callbackSecret } from '../payments/index.ts';
import { answerLot, expireHolds } from './answer.ts';

// Each test signs up two people first, which takes a while on a busy computer.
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
  const browser = new Browser(app, db, `10.3.0.${(people += 1)}`);
  const phone = newPhone();
  await browser.signUp(phone, { name, roles: [role], wardId: role === 'farmer' ? WARDS.tulimani : WARDS.nairobi, language: 'en' });
  const { id } = (await browser.call('GET', '/me')).body as { id: string };
  return Object.assign(browser, { phone, id });
}

/** An order for 10 of 40 sacks at KES 4,000, that a farmer has accepted: KES 4,000 deposit and 1,200 fee. */
async function accepted() {
  const [farmer, buyer] = [await person('Wanjiru Siri', 'farmer'), await person('Otieno Siri', 'buyer')];
  const harvest = await addHarvest(owner, {
    product: 'maize-dry', unit: 'sack_90kg', variety: 'White', grams: 90_000, quantity: 40, confirmed: true, priceCents: 400_000,
    wardId: WARDS.tulimani, farmerId: farmer.id,
  });
  const { body } = await buyer.call('POST', '/me/orders', {
    wardId: WARDS.nairobi, pickup: { day: addDays(todayInKenya(), 8), hour: 9 },
    lots: [{ listingId: harvest.id, quantity: 10, pricePerUnitCents: 400_000 }],
  });
  const { id } = body as { id: string };
  const read = async () => (await buyer.call('GET', `/me/orders/${id}`)).body as Order;
  const lotId = (await read()).lots[0]?.id ?? '';
  await answerLot(db, testKeys, farmer.id, lotId, true);
  const pay = () => buyer.call('POST', `/me/orders/${id}/pay`);
  const stock = async () => {
    const { rows } = await owner.query<{ held: number; booked: number }>(
      'SELECT quantity_held AS held, quantity_booked AS booked FROM listings WHERE id = $1', [harvest.id]);
    return rows[0];
  };
  return { farmer, buyer, harvest, id, lotId, read, pay, stock };
}
/** What Daraja sends when a prompt has ended. */
const callback = (one: { ourReference: string; reference: string; receipt: string } | undefined, secret = callbackSecret(testKeys)) =>
  new Browser(app, db, '10.9.0.1').call('POST', `/mpesa/callbacks/${secret}/${one?.ourReference}`, {
    Body: {
      stkCallback: {
        MerchantRequestID: '1', CheckoutRequestID: one?.reference, ResultCode: 0, ResultDesc: 'In words',
        CallbackMetadata: { Item: [{ Name: 'Amount', Value: 1 }, { Name: 'MpesaReceiptNumber', Value: one?.receipt }, { Name: 'Balance' }] },
      },
    },
  });
const receiptOf = async (reference: string | undefined) =>
  (await owner.query<{ mpesa_receipt: string | null }>('SELECT mpesa_receipt FROM payments WHERE our_reference = $1', [reference])).rows[0]?.mpesa_receipt;
const refused = (status: number, code: string) => expect.objectContaining({ status, body: { error: { code } } }) as unknown;
const entries = async (table: string) => Number((await owner.query<{ count: string }>(`SELECT count(*) FROM ${table}`)).rows[0]?.count);
const difference = (after: Record<string, number>, before: Record<string, number>) =>
  Object.fromEntries(Object.keys({ ...after, ...before }).map((key): [string, number] => [key, (after[key] ?? 0) - (before[key] ?? 0)]).filter(([, cents]) => cents !== 0));

test('a payment books the lot, and only then do both sides meet', async () => {
  const { farmer, buyer, id, read, pay, stock } = await accepted();
  const before = await balances(owner);
  expect((await pay()).status).toBe(204);
  expect(await pay()).toEqual(refused(409, 'payment_open'));
  expect(await buyer.call('POST', `/me/orders/${id}/cancel`)).toEqual(refused(409, 'payment_open'));
  expect(await read()).toMatchObject({ stage: 'to_pay', payment: 'created', lots: [{ contact: null, code: null }] });

  await receiveSms(db);
  await mpesa.settle();
  expect([...mpesa.taken.values()]).toMatchObject([{ kind: 'payment', phone: buyer.phone, amountCents: 520_000 }]);
  expect(difference(await balances(owner), before)).toEqual({ mpesa: 520_000, deposits_held: -400_000, fee_income: -120_000 });
  expect(await stock()).toEqual({ held: 0, booked: 10 });

  const order = await read();
  const [lot] = order.lots;
  expect(order).toMatchObject({ stage: 'booked', payment: 'succeeded' });
  expect(lot).toMatchObject({
    status: 'booked',
    contact: { name: 'Wanjiru Siri', phone: farmer.phone, pin: { latitude: expect.any(Number) as number } },
    code: expect.stringMatching(/^\d{6}$/) as string,
  });
  const [booking] = (await farmer.call('GET', '/me/bookings')).body as Booking[];
  expect(booking).toMatchObject({ status: 'booked', contact: { name: 'Otieno Siri', phone: buyer.phone, pin: null } });
  // The code is what the farmer has to get from the buyer, so the farmer's side never holds it.
  expect(JSON.stringify(booking)).not.toContain(lot?.code);

  const sms = await receiveSms(db);
  const toFarmer = sms.find((one) => one.phone === farmer.phone)?.text;
  const toBuyer = sms.find((one) => one.phone === buyer.phone)?.text;
  expect(toFarmer).toContain(buyer.phone);
  expect(toFarmer).not.toContain(lot?.code);
  expect(toBuyer).toContain(farmer.phone);
  expect(toBuyer).toContain(lot?.code);
  const { rows } = await owner.query<{ params: unknown; secret: unknown }>(
    `SELECT params, secret_params_encrypted AS secret FROM messages_out WHERE template LIKE 'lot_booked%'`);
  for (const row of rows) {
    expect(row.secret).toBeNull();
    expect(JSON.stringify(row.params)).not.toMatch(/Siri|2547/);
  }
});

test('contacts disappear some time after the end', async () => {
  const { read, pay, lotId, farmer } = await accepted();
  await pay();
  await mpesa.settle();
  const end = (days: number) =>
    owner.query(`UPDATE lots SET status = 'cancelled_by_farmer', ended_at = now() - make_interval(days => $2) WHERE id = $1`, [lotId, days]);
  await end(29);
  expect((await read()).lots[0]).toMatchObject({ contact: { name: 'Wanjiru Siri' }, code: null });
  await end(31);
  expect((await read()).lots[0]?.contact).toBeNull();
  expect(((await farmer.call('GET', '/me/bookings')).body as Booking[])[0]?.contact).toBeNull();
});

test('repeated callbacks, and many workers, book and record once', async () => {
  const { read, pay, stock } = await accepted();
  await pay();
  await mpesa.round();
  const [reference] = [...mpesa.taken.values()];
  const recorded = await entries('ledger_entries');
  await Promise.all([1, 2, 3].map(() => callback(reference)));
  await Promise.all([1, 2, 3, 4].map(() => mpesa.work()));
  expect((await read()).stage).toBe('booked');
  expect(await entries('ledger_entries')).toBe(recorded + 1);

  // The same message again, long after.
  const [money, sms] = [await balances(owner), await receiveSms(db)];
  expect(sms).toHaveLength(4);
  for (const again of [1, 2]) expect([again, (await callback(reference)).status]).toEqual([again, 200]);
  expect(await mpesa.work()).toBe(0);
  expect(await balances(owner)).toEqual(money);
  expect(await receiveSms(db)).toEqual([]);
  expect(await stock()).toEqual({ held: 0, booked: 10 });
});

test('a callback is not believed: M-Pesa is asked', async () => {
  const { read, pay } = await accepted();
  await pay();
  await mpesa.round();
  const [reference] = [...mpesa.taken.values()];
  expect(await callback(reference, 'a-guess')).toEqual(refused(404, 'not_found'));
  mpesa.outcome = 'pending';
  expect((await callback(reference)).status).toBe(200);
  expect(await mpesa.work()).toBe(1);
  expect(await read()).toMatchObject({ stage: 'to_pay', payment: 'pending' });
  // One that nobody has ever heard of does no harm either.
  expect((await callback({ ourReference: 'MVP-UNKNOWN', reference: 'unknown', receipt: 'X' })).status).toBe(200);
  mpesa.outcome = 'succeeded';
  await mpesa.settle();
  expect((await read()).stage).toBe('booked');
});

test('the receipt comes only with the callback, before or after the answer', async () => {
  for (const isEarly of [true, false]) {
    mpesa = new TestMpesa(db, owner);
    mpesa.likeDaraja = true;
    const { read, pay } = await accepted();
    await pay();
    await mpesa.round();
    const [one] = [...mpesa.taken.values()];
    if (isEarly) await callback(one);
    await mpesa.settle();
    expect((await read()).stage).toBe('booked');
    expect(await receiptOf(one?.ourReference)).toBe(isEarly ? one?.receipt : null);
    const money = await balances(owner);
    await callback(one);
    expect(await receiptOf(one?.ourReference)).toBe(one?.receipt);
    // Someone else's reference on our payment changes nothing.
    await callback(one && { ...one, reference: 'another', receipt: 'ANOTHER' });
    expect(await receiptOf(one?.ourReference)).toBe(one?.receipt);
    expect(await balances(owner)).toEqual(money);
  }
});

test('the answer to our request is lost: the buyer is asked once, and the callback finds the payment', async () => {
  mpesa.likeDaraja = true;
  const { read, pay } = await accepted();
  await pay();
  mpesa.line = 'lost';
  await mpesa.round();
  mpesa.line = 'good';
  for (let round = 0; round < 3; round += 1) await mpesa.round();
  // However long it takes.
  await owner.query(`UPDATE payments SET created_at = now() - interval '11 minutes' WHERE status = 'pending'`);
  await mpesa.round();
  expect(await read()).toMatchObject({ stage: 'to_pay', payment: 'pending' });
  expect(mpesa.taken.size).toBe(1);
  await callback([...mpesa.taken.values()][0]);
  await mpesa.settle();
  expect((await read()).stage).toBe('booked');
  expect(mpesa.taken.size).toBe(1);
});

test('M-Pesa says that it sent nothing: the prompt goes out a little later, or not at all', async () => {
  mpesa.likeDaraja = true;
  mpesa.line = 'busy';
  const one = await accepted();
  await one.pay();
  await mpesa.round();
  await mpesa.round();
  expect(await one.read()).toMatchObject({ payment: 'created' });
  mpesa.line = 'good';
  await mpesa.settle();
  expect((await one.read()).stage).toBe('booked');

  const other = await accepted();
  await other.pay();
  mpesa.line = 'busy';
  await owner.query(`UPDATE payments SET created_at = now() - interval '11 minutes' WHERE status = 'created'`);
  await mpesa.round();
  expect(await other.read()).toMatchObject({ stage: 'to_pay', payment: 'failed' });
  expect(mpesa.taken.size).toBe(1);
});

test('no callback at all: the worker finds out by itself', async () => {
  const { read, pay } = await accepted();
  await pay();
  await mpesa.round();
  // Only what is due. The first look comes a few seconds after the prompt.
  expect(await mpesa.work()).toBe(0);
  await owner.query(`UPDATE payments SET check_at = check_at - interval '5 seconds' WHERE status = 'pending'`);
  expect(await mpesa.work()).toBe(1);
  expect((await read()).stage).toBe('booked');
});

test('a timeout is not a failure, and does not ask the buyer twice', async () => {
  const { read, pay } = await accepted();
  await pay();
  mpesa.line = 'lost';
  await mpesa.round();
  await mpesa.round();
  expect(await read()).toMatchObject({ stage: 'to_pay', payment: 'pending' });
  expect(await pay()).toEqual(refused(409, 'payment_open'));
  mpesa.line = 'good';
  await mpesa.settle();
  expect((await read()).stage).toBe('booked');
  expect(mpesa.taken.size).toBe(1);
});

test('M-Pesa was down: the same prompt goes out later, but not hours later', async () => {
  const one = await accepted();
  await one.pay();
  mpesa.line = 'down';
  await mpesa.round();
  mpesa.line = 'good';
  await mpesa.settle();
  expect((await one.read()).stage).toBe('booked');

  const other = await accepted();
  await other.pay();
  mpesa.line = 'down';
  await mpesa.round();
  mpesa.line = 'good';
  await owner.query(`UPDATE payments SET created_at = now() - interval '11 minutes' WHERE status = 'pending'`);
  await mpesa.settle();
  expect(await other.read()).toMatchObject({ stage: 'to_pay', payment: 'failed' });
  expect(mpesa.taken.size).toBe(1);
});

test('a wrong PIN: the buyer can try again', async () => {
  const { read, pay } = await accepted();
  const before = await balances(owner);
  await pay();
  mpesa.outcome = 'failed';
  await mpesa.settle();
  expect(await read()).toMatchObject({ stage: 'to_pay', payment: 'failed' });
  expect(await balances(owner)).toEqual(before);
  mpesa.outcome = 'succeeded';
  expect((await pay()).status).toBe(204);
  await mpesa.settle();
  expect((await read()).stage).toBe('booked');
});

async function paidTooLate() {
  const one = await accepted();
  await one.pay();
  await mpesa.round();
  await owner.query(`UPDATE orders SET payment_due_at = now() WHERE id = $1`, [one.id]);
  await expireHolds(db, testKeys);
  expect(await one.read()).toMatchObject({ stage: 'ended', lots: [{ status: 'expired' }] });
  expect(await one.stock()).toEqual({ held: 0, booked: 0 });
  return one;
}

test('a late payment still books what nobody else has taken', async () => {
  const { read, stock } = await paidTooLate();
  await mpesa.settle();
  expect(await read()).toMatchObject({ stage: 'booked', lots: [{ status: 'booked' }] });
  expect(await stock()).toEqual({ held: 0, booked: 10 });
});

test('a late payment goes back when the produce is gone', async () => {
  const { buyer, harvest, read } = await paidTooLate();
  await owner.query('UPDATE listings SET quantity_booked = 31 WHERE id = $1', [harvest.id]);
  const before = await balances(owner);
  await receiveSms(db);
  await mpesa.settle();
  expect(await read()).toMatchObject({ stage: 'ended', lots: [{ status: 'expired', contact: null }] });
  expect(mpesa.sentTo(buyer.phone)).toBe(520_000);
  expect(await balances(owner)).toEqual(before);
  expect((await receiveSms(db)).map((sms) => sms.text)).toEqual([
    expect.stringContaining('came too late') as unknown, expect.stringContaining('KES 5,200') as unknown,
  ]);
});

test('another amount than we asked for is left for a person to look at', async () => {
  const { read, pay } = await accepted();
  await pay();
  await mpesa.round();
  for (const one of mpesa.taken.values()) one.amountCents = 100;
  await mpesa.round();
  expect(await read()).toMatchObject({ stage: 'to_pay', payment: 'pending' });
  expect(mpesa.trouble.join()).toContain('another amount');
});

test('the ledger refuses what does not balance, and any change', async () => {
  const add = async (cents: number[]) => {
    const client = await owner.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<{ id: string }>(`INSERT INTO ledger_entries (event_key, description) VALUES (gen_random_uuid(), 'test') RETURNING id`);
      for (const [index, amount] of cents.entries()) {
        await client.query(`INSERT INTO ledger_lines (entry_id, line_no, account, amount_cents) VALUES ($1, $2, 'mpesa', $3)`, [rows[0]?.id, index, amount]);
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  };
  await expect(add([100, -99])).rejects.toThrow('does not balance');
  await expect(add([])).rejects.toThrow('does not balance');
  await add([100, -100]);
  for (const change of ['UPDATE ledger_lines SET amount_cents = 1', 'DELETE FROM ledger_lines', 'UPDATE ledger_entries SET description = $$x$$', 'DELETE FROM ledger_entries']) {
    // As the user that the API and the worker have.
    await expect(db.execute(change)).rejects.toMatchObject({ cause: { message: expect.stringContaining('permission denied') as string } });
  }
});
