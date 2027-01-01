import { addDays, todayInKenya, type Booking, type Order } from '@mavuno/shared';
import type { FastifyInstance } from 'fastify';
import { answerLot } from '../src/modules/orders/index.ts';
import { Browser, newPhone, receiveSms, testKeys } from './app.ts';
import type { TestDatabase } from './database.ts';
import { addHarvest, WARDS } from './harvests.ts';
import { TestMpesa } from './mpesa.ts';

export type Trader = Browser & { phone: string; id: string };

/** People who sign up, and bookings between them that are paid for. */
export function trading(app: FastifyInstance, { db, owner }: TestDatabase) {
  const mpesa = new TestMpesa(db, owner);
  let people = 0;

  async function person(role: 'farmer' | 'buyer', name = role === 'farmer' ? 'Wanjiru Mfano' : 'Otieno Mfano'): Promise<Trader> {
    people += 1;
    const browser = new Browser(app, db, `10.6.${Math.floor(people / 200)}.${(people % 200) + 1}`);
    const phone = newPhone();
    await browser.signUp(phone, { name, roles: [role], wardId: role === 'farmer' ? WARDS.tulimani : WARDS.nairobi, language: 'en' });
    const { id } = (await browser.call('GET', '/me')).body as { id: string };
    return Object.assign(browser, { phone, id });
  }

  /** One sack at KES 4,000: KES 400 deposit and 120 fee. Between these two, or two new people. */
  async function book({ farmer, buyer }: { farmer?: Trader; buyer?: Trader } = {}) {
    const [seller, customer] = [farmer ?? (await person('farmer')), buyer ?? (await person('buyer'))];
    const harvest = await addHarvest(owner, {
      product: 'maize-dry', unit: 'sack_90kg', variety: 'White', grams: 90_000, quantity: 10, confirmed: true, priceCents: 400_000,
      from: 0, wardId: WARDS.tulimani, farmerId: seller.id,
    });
    const { body } = await customer.call('POST', '/me/orders', {
      wardId: WARDS.nairobi, pickup: { day: addDays(todayInKenya(), 8), hour: 9 },
      lots: [{ listingId: harvest.id, quantity: 1, pricePerUnitCents: 400_000 }],
    });
    const { id: orderId } = body as { id: string };
    const lot = async () => {
      const [one] = ((await customer.call('GET', `/me/orders/${orderId}`)).body as Order).lots;
      if (!one) throw new Error('No lot');
      return one;
    };
    const lotId = (await lot()).id;
    await answerLot(db, testKeys, seller.id, lotId, true);
    await customer.call('POST', `/me/orders/${orderId}/pay`);
    await mpesa.settle();
    await receiveSms(db);
    const booking = async () => ((await seller.call('GET', '/me/bookings')).body as Booking[]).find((one) => one.id === lotId);
    const handOver = async () => seller.call('POST', `/me/bookings/${lotId}/handover`, { code: (await lot()).code, quantity: 1 });
    /** As if the pickup were this many hours from now. */
    const pickupIn = (hours: number) => owner.query('UPDATE lots SET pickup_at = now() + make_interval(hours => $2) WHERE id = $1', [lotId, hours]);
    return { farmer: seller, buyer: customer, harvest, orderId, lotId, lot, booking, handOver, pickupIn };
  }
  return { person, book, mpesa };
}
