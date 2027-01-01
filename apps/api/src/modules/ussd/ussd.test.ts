import { addDays, todayInKenya, type Language, type Order, type SearchResult } from '@mavuno/shared';
import { beforeEach, expect, test, vi } from 'vitest';
import { Browser, newPhone, receiveSms, testApp, testKeys } from '../../../test/app.ts';
import { testDatabase } from '../../../test/database.ts';
import { addHarvest, WARDS, type Harvest } from '../../../test/harvests.ts';
import { balances, TestMpesa } from '../../../test/mpesa.ts';
import { ussdSecret } from './index.ts';
import { cleanUpUssd } from './session.ts';
import { texts } from './text.ts';

vi.setConfig({ testTimeout: 20_000 });
const { db, owner } = await testDatabase();
const app = await testApp({ db });
let mpesa = new TestMpesa(db, owner);
beforeEach(async () => {
  mpesa = new TestMpesa(db, owner);
  await receiveSms(db);
});

/** A phone with buttons. It sends what Africa's Talking sends: everything typed so far, each time. */
class ButtonPhone {
  readonly number: string;
  #session = '';
  #typed: string[] = [];
  screens: string[] = [];

  constructor(number: string) {
    this.number = number;
  }

  async send(secret = ussdSecret(testKeys), change = {}) {
    const response = await app.inject({
      method: 'POST',
      url: `/api/ussd/${secret}`,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({
        sessionId: this.#session, serviceCode: '*384*1234#', phoneNumber: this.number, networkCode: '63902', text: this.#typed.join('*'), ...change,
      }).toString(),
    });
    if (response.statusCode === 200) this.screens.push(response.body);
    return response;
  }

  async dial(): Promise<string> {
    this.#session = crypto.randomUUID();
    this.#typed = [];
    return (await this.send()).body;
  }

  /** Types answers one by one, and gives the last screen. */
  async type(...answers: string[]): Promise<string> {
    let screen = '';
    for (const answer of answers) {
      this.#typed.push(answer);
      screen = (await this.send()).body;
    }
    return screen;
  }

  /** Finds the number in front of a choice on the last screen, and types it. */
  async choose(...words: string[]): Promise<string> {
    let screen = '';
    for (const word of words) {
      const line = this.screens.at(-1)?.split('\n').find((one) => /^\d+\. /.test(one) && one.includes(word));
      if (!line) throw new Error(`No "${word}" on this screen:\n${this.screens.at(-1)}`);
      screen = await this.type(line.split('.')[0] ?? '');
    }
    return screen;
  }
}

let people = 0;
async function person(role: 'farmer' | 'buyer', language: Language = 'en') {
  const browser = new Browser(app, db, `10.4.0.${(people += 1)}`);
  const phone = newPhone();
  await browser.signUp(phone, {
    name: role === 'farmer' ? 'Wanjiru Siri' : 'Otieno Siri', roles: [role], wardId: role === 'farmer' ? WARDS.tulimani : WARDS.nairobi, language,
  });
  const { id } = (await browser.call('GET', '/me')).body as { id: string };
  return Object.assign(browser, { phone, id, buttons: new ButtonPhone(phone) });
}
const day = (days: number) => addDays(todayInKenya(), days);
/** As it is typed: day and month. */
const typed = (days: number) => day(days).slice(8) + day(days).slice(5, 7);
const maize: Harvest = { product: 'maize-dry', unit: 'sack_90kg', variety: 'White', grams: 90_000, quantity: 40, confirmed: true, priceCents: 400_000, wardId: WARDS.tulimani };
const listMaize = async (phone: ButtonPhone) => {
  await phone.choose('List a harvest', 'Maize, dry', 'White', '90 kg sack');
  return phone.type('40', '4000', typed(2), typed(4), typed(20));
};

test('a farmer lists, accepts and completes an order with nothing but a button phone', async () => {
  const [farmer, buyer] = [await person('farmer'), await person('buyer')];
  const phone = farmer.buttons;
  expect(await phone.dial()).toMatch(/^CON Mavuno\n1\. List a harvest\n/);
  expect(await listMaize(phone)).toContain('How is it dried?');
  expect(await phone.choose('In the sun')).toContain('40 x Maize, dry, 90 kg sack, KES 4,000');
  expect(await phone.choose('Yes, publish it')).toMatch(/^END Published/);
  // A farm was made in the ward given at sign-up.
  expect((await farmer.call('GET', '/me/farms')).body).toMatchObject([{ place: { wardId: WARDS.tulimani }, pin: null }]);

  // It is near enough to be certain, so all of it can be booked.
  await phone.dial();
  expect(await phone.choose('My listings', '40 x Maize', 'Confirm')).toContain('You expected 40.');
  expect(await phone.type('38', '1')).toMatch(/^END Confirmed/);

  const products = (await buyer.call('GET', '/products')).body as { id: number; slug: string }[];
  const { matches } = (await buyer.call('GET', `/search?productId=${products.find((one) => one.slug === 'maize-dry')?.id}&wardId=${WARDS.nairobi}`)).body as SearchResult;
  expect(matches).toMatchObject([{ quantityFree: 38, harvestConfirmed: true }]);
  const placed = await buyer.call('POST', '/me/orders', {
    wardId: WARDS.nairobi, pickup: { day: day(8), hour: 9 }, lots: [{ listingId: matches[0]?.id, quantity: 10, pricePerUnitCents: 400_000 }],
  });
  const { id } = placed.body as { id: string };
  const read = async () => (await buyer.call('GET', `/me/orders/${id}`)).body as Order;

  await phone.dial();
  const offered = await phone.choose('My bookings', '(answer)');
  expect(offered).toContain('KES 40,000 in all');
  expect(offered).not.toMatch(/Otieno|07\d/);
  expect(await phone.choose('Accept')).toMatch(/^END Accepted/);
  await phone.dial();
  expect(await phone.choose('My bookings', 'not paid yet')).toMatch(/^END .*\nThe buyer has not paid/);

  expect((await buyer.call('POST', `/me/orders/${id}/pay`)).status).toBe(204);
  await mpesa.settle();
  await phone.dial();
  expect(await phone.choose('My bookings', '(booked)')).toContain(`Otieno Siri, 0${buyer.phone.slice(4)}`);

  const code = (await read()).lots[0]?.code ?? '';
  await phone.dial();
  expect(await phone.choose('Enter handover code', 'Maize')).toContain('Booked: 10.');
  expect(await phone.type('11')).toMatch(/^CON Type a whole number/);
  expect(await phone.type('10', '000000')).toMatch(/^CON That code is wrong/);
  expect(await phone.type(code)).toMatch(/^END Done/);
  expect((await read()).lots[0]).toMatchObject({ status: 'completed', quantityCollected: 10 });
  await mpesa.settle();
  // The deposit has gone to the farmer, and only the fee is left.
  expect(await balances(owner)).toEqual({ mpesa: 120_000, fee_income: -120_000 });
  // The code is nowhere in what was saved.
  const { rows } = await owner.query('SELECT step, answers, screen FROM ussd_sessions');
  expect(JSON.stringify(rows)).not.toContain(code);
  for (const screen of phone.screens) expect(screen.length, screen).toBeLessThanOrEqual(182 + 4);
});

test('the line drops while listing: dialling again goes on from there', async () => {
  const { buttons: phone } = await person('farmer');
  await phone.dial();
  await phone.choose('List a harvest', 'Maize, dry', 'White', '90 kg sack');
  await phone.type('40');
  expect(await phone.dial()).toContain('You had begun to list a harvest.');
  // It drops again, before anything is chosen.
  await phone.dial();
  expect(await phone.choose('Go on')).toContain('Price for one');
  await phone.type('4000', typed(2), typed(4), typed(20));
  await phone.choose('In the sun', 'Yes, publish it');
  expect(await phone.dial()).toContain('1. List a harvest');

  await phone.choose('List a harvest', 'Beans');
  await phone.dial();
  expect(await phone.choose('Start again')).toContain('1. List a harvest');
  await phone.choose('List a harvest', 'Beans');
  await owner.query(`UPDATE ussd_sessions SET expires_at = now() - interval '2 days'`);
  expect(await phone.dial()).toContain('1. List a harvest');
  await cleanUpUssd(db);
  expect((await owner.query('SELECT 1 FROM ussd_sessions')).rows).toHaveLength(1);
});

test('the same request many times at once does its work once', async () => {
  const farmer = await person('farmer');
  await farmer.buttons.dial();
  await listMaize(farmer.buttons);
  await farmer.buttons.choose('In the sun');
  await farmer.buttons.type('1');
  const again = await Promise.all(Array.from({ length: 6 }, () => farmer.buttons.send()));
  for (const { body } of again) expect(body).toMatch(/^END Published/);
  expect((await farmer.call('GET', '/me/listings')).body).toHaveLength(1);
});

test('wrong codes stay counted, however they are typed', async () => {
  const [farmer, buyer] = [await person('farmer'), await person('buyer')];
  const harvest = await addHarvest(owner, { ...maize, farmerId: farmer.id });
  const { body } = await buyer.call('POST', '/me/orders', {
    wardId: WARDS.nairobi, pickup: { day: day(8), hour: 9 }, lots: [{ listingId: harvest.id, quantity: 10, pricePerUnitCents: 400_000 }],
  });
  const { id } = body as { id: string };
  await farmer.buttons.dial();
  await farmer.buttons.choose('My bookings', 'Maize', 'Accept');
  await buyer.call('POST', `/me/orders/${id}/pay`);
  await mpesa.settle();
  const lot = ((await buyer.call('GET', `/me/orders/${id}`)).body as Order).lots[0];
  const wrong = lot?.code === '111111' ? '222222' : '111111';
  await farmer.buttons.dial();
  await farmer.buttons.choose('Enter handover code', 'Maize');
  await farmer.buttons.type('10', wrong, wrong, wrong);
  const tries = async () => (await owner.query<{ tries: number }>('SELECT handover_attempts AS tries FROM lots WHERE id = $1', [lot?.id])).rows[0]?.tries;
  expect(await tries()).toBe(3);
  for (let count = 0; count < 5; count += 1) await farmer.buttons.type(wrong);
  expect(await farmer.buttons.type(lot?.code ?? '')).toContain('Too many wrong codes');
});

test('a farmer offers a harvest to a buyer who asks', async () => {
  const [farmer, buyer] = [await person('farmer'), await person('buyer')];
  const products = (await buyer.call('GET', '/products')).body as { id: number; slug: string; units: { id: number; code: string }[] }[];
  const product = products.find((one) => one.slug === 'maize-dry');
  const asked = await buyer.call('POST', '/me/requests', {
    productId: product?.id, varietyId: null, unitId: product?.units.find((one) => one.code === 'sack_90kg')?.id, quantity: 10, wardId: WARDS.nairobi,
    neededFrom: day(5), neededBy: day(12), maxPricePerUnitCents: 390_000, notes: '',
  });
  const phone = farmer.buttons;
  await phone.dial();
  // Without a farm, nothing is near.
  expect(await phone.choose('Requests near me')).toMatch(/^END No buyer near you/);
  await farmer.call('POST', '/me/farms', { name: null, wardId: WARDS.tulimani, pin: null });
  await phone.dial();
  const seen = await phone.choose('Requests near me', '10 x Maize');
  expect(seen).toContain('Nairobi, 73 km');
  expect(seen).toContain('At most KES 3,900');
  expect(await phone.choose('Make an offer')).toMatch(/^END You have no harvest/);

  await addHarvest(owner, { ...maize, farmerId: farmer.id });
  await phone.dial();
  await phone.choose('Requests near me', '10 x Maize', 'Make an offer', '40 x White');
  expect(await phone.type('41')).toContain('You do not have that much left.');
  await phone.type('10');
  expect(await phone.type('4000')).toContain('more than the buyer will pay');
  expect(await phone.type('3800')).toContain('Offer 10 x Maize, dry, 90 kg sack at KES 3,800');
  expect(await phone.choose('Send the offer')).toMatch(/^END Sent/);
  const { id } = asked.body as { id: string };
  expect((await buyer.call('GET', `/me/requests/${id}`)).body).toMatchObject({ offers: [{ quantity: 10, pricePerUnitCents: 380_000 }] });
});

test('a farmer reports that the buyer did not come', async () => {
  const [farmer, buyer] = [await person('farmer'), await person('buyer')];
  const harvest = await addHarvest(owner, { ...maize, farmerId: farmer.id });
  const { body } = await buyer.call('POST', '/me/orders', {
    wardId: WARDS.nairobi, pickup: { day: day(8), hour: 9 }, lots: [{ listingId: harvest.id, quantity: 10, pricePerUnitCents: 400_000 }],
  });
  const { id } = body as { id: string };
  const phone = farmer.buttons;
  await phone.dial();
  await phone.choose('My bookings', 'Maize', 'Accept');
  await buyer.call('POST', `/me/orders/${id}/pay`);
  await mpesa.settle();
  await phone.dial();
  expect(await phone.choose('Help', 'Report a problem')).toMatch(/^END You can report a problem from/);
  const lot = ((await buyer.call('GET', `/me/orders/${id}`)).body as Order).lots[0];
  await owner.query(`UPDATE lots SET pickup_at = now() - interval '3 hours' WHERE id = $1`, [lot?.id]);
  await phone.dial();
  await phone.choose('Help', 'Report a problem', '10 x Maize', 'did not come');
  expect(await phone.type('')).toMatch(/^CON Write a few words first/);
  expect(await phone.type('I waited until dark')).toMatch(/^END Reported/);
  expect((await buyer.call('GET', `/me/lots/${lot?.id}/dispute`)).body).toMatchObject({ dispute: { kind: 'no_show', reason: 'I waited until dark', openedBy: 'farmer' } });
});

test('a farmer sends an ID number for the badge, and it is never saved with the session', async () => {
  const farmer = await person('farmer');
  const phone = farmer.buttons;
  await phone.dial();
  expect(await phone.choose('My badge')).toMatch(/^CON My badge: none yet\nNational ID: not sent\nFarm: an agent/);
  expect(await phone.choose('Send my ID number')).toContain('not your real one. We erase it after 5 years');
  expect(await phone.type('12345')).toMatch(/^CON That is not 7 to 9 digits/);
  await phone.type('20000001');
  expect(await phone.type('20000002')).toMatch(/^CON Those two were not the same/);
  await phone.type('20000001');
  expect((await farmer.call('GET', '/me/trust')).body).toMatchObject({ identity: 'none' });
  expect(await phone.type('20000001')).toMatch(/^END Sent/);
  expect((await farmer.call('GET', '/me/trust')).body).toMatchObject({ identity: 'pending' });
  await phone.dial();
  expect(await phone.choose('My badge')).toMatch(/^END .*\nNational ID: we are checking it/);
  const { rows } = await owner.query('SELECT step, answers, screen FROM ussd_sessions WHERE user_id = $1', [farmer.id]);
  expect(JSON.stringify(rows)).not.toMatch(/2000000/);
  for (const screen of phone.screens) expect(screen.length, screen).toBeLessThanOrEqual(182 + 4);
});

test('a list that is too long for one screen goes on with 99', async () => {
  const farmer = await person('farmer');
  for (let count = 0; count < 9; count += 1) await addHarvest(owner, { ...maize, farmerId: farmer.id, quantity: 100 + count });
  await farmer.buttons.dial();
  const first = await farmer.buttons.choose('My listings');
  const second = await farmer.buttons.choose('More');
  expect(first).toContain('\n1. ');
  expect(second).not.toContain('\n1. ');
  for (const screen of [first, second]) expect(screen.length).toBeLessThanOrEqual(182 + 4);
  expect(await farmer.buttons.choose('x Maize')).toMatch(/^CON 10\d x Maize/);
  expect(await farmer.buttons.type('0')).toContain('1. List a harvest');

  await farmer.buttons.choose('My listings', 'x Maize');
  expect(await farmer.buttons.choose('Stop selling it')).toContain('You cannot undo this');
  const open = async () => ((await farmer.call('GET', '/me/listings')).body as { status: string }[]).filter((one) => one.status === 'active').length;
  expect(await open()).toBe(9);
  expect(await farmer.buttons.choose('Yes, stop')).toMatch(/^END Stopped/);
  expect(await open()).toBe(8);
});

test('answers that make no sense are asked again', async () => {
  const { buttons: phone } = await person('farmer');
  await phone.dial();
  expect(await phone.type('8')).toMatch(/^CON Choose a number from the list\.\nMavuno/);
  await phone.choose('List a harvest', 'Beans');
  // Rule G4.
  await phone.choose('Other');
  expect(await phone.type('call 0712345678')).toMatch(/^CON Use 1 to 60 letters/);
  await phone.type('Local');
  await phone.choose('90 kg sack');
  expect(await phone.type('many')).toMatch(/^CON Type a whole number/);
  await phone.type('4', '9000');
  expect(await phone.type('3113')).toMatch(/^CON Type day and month/);
  await phone.type(typed(5));
  expect(await phone.type(typed(4))).toMatch(/^CON That day is too early/);
});

test('who may use it', async () => {
  const stranger = new ButtonPhone(newPhone());
  expect(await stranger.dial()).toBe(`END ${texts.sw.noAccount}`);
  const buyer = await person('buyer');
  expect(await buyer.buttons.dial()).toBe(`END ${texts.en.notFarmer}`);
  const farmer = await person('farmer', 'sw');
  expect(await farmer.buttons.dial()).toContain('1. Orodhesha mavuno');
  await owner.query(`UPDATE users SET status = 'banned' WHERE id = $1`, [farmer.id]);
  expect(await farmer.buttons.dial()).toMatch(/^END /);

  // Only Africa's Talking knows the address, and one phone cannot go on with another's session.
  const other = await person('farmer');
  await other.buttons.dial();
  expect((await other.buttons.send('wrong')).statusCode).toBe(404);
  expect((await other.buttons.send(undefined, { phoneNumber: buyer.phone })).statusCode).toBe(404);
  expect((await other.buttons.send(undefined, { phoneNumber: 'none' })).statusCode).toBe(400);

  await owner.query(`UPDATE settings SET value = '2' WHERE key = 'ussd_sessions_per_phone_per_hour'`);
  await other.buttons.dial();
  expect(await other.buttons.dial()).toBe(`END ${texts.en.tooOften}`);
  await owner.query(`UPDATE settings SET value = '40' WHERE key = 'ussd_sessions_per_phone_per_hour'`);
});

test('every sentence fits on one screen, in both languages', () => {
  const [name, day] = ['Mnunuzi Mfano wa Mbali, 0712345678', '12 Januari - 12 Februari'];
  const [what, money, where] = ['1000 x Mahindi makavu, gunia la kilo 90', 'KES 1,000,000', 'Elgeyo-Marakwet, 350 km'];
  for (const t of Object.values(texts)) {
    const menu = [t.menu, ...t.menuItems.map((item, index) => `${index + 1}. ${item}`)].join('\n');
    const withChoice = (text: string, items: readonly string[]) => [text, ...items.map((item) => `1. ${item}`), t.back].join('\n');
    const all = [
      menu, withChoice(t.continue, t.continueItems), withChoice(t.review(`${what}, ${money}`, day), t.reviewItems),
      withChoice(t.offered('MV-AAAAA', what, '12 Januari, 09:00', money), t.offeredItems), t.waiting('MV-AAAAA', what),
      t.booked('MV-AAAAA', what, '12 Januari, 09:00', name, money), t.collected('MV-AAAAA', 1000),
      withChoice(t.request(what, where, '12 Januari', money), t.requestItems), t.offerPrice(money), t.offerQuantity(1000, 'gunia la kilo 90'),
      withChoice(t.offerReview(what, money), t.offerItems), withChoice(t.listing(what, day, 1000, false), [t.confirmItem, t.withdrawItem]),
      t.confirmQuantity(1000), withChoice(t.withdrawReview(what), t.withdrawItems), t.confirmDay('12 Januari'), ...Object.values(t.badgeLevels).flatMap((level) => Object.values(t.badgeIdentity).map((id) => withChoice(t.badge(level, id, t.badgeFarmNo), t.badgeItems))),
      ...[t.idDiffered, t.idWrong].map((why) => `${why}\n${t.idNumber(10)}\n${t.back}`), withChoice(t.helpTitle, t.helpItems), withChoice(t.whatProblem, Object.values(t.problems)), ...Object.values(t.errors),
      ...Object.values(t).filter((one) => typeof one === 'string'),
    ];
    for (const text of all) expect(text.length, text).toBeLessThanOrEqual(182);
  }
});
