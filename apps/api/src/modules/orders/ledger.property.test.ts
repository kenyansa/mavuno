import { addDays, todayInKenya } from '@mavuno/shared';
import * as fc from 'fast-check';
import { expect, test, vi } from 'vitest';
import { receiveSms, testKeys } from '../../../test/app.ts';
import { testDatabase } from '../../../test/database.ts';
import { addHarvest, WARDS } from '../../../test/harvests.ts';
import { balances, TestMpesa } from '../../../test/mpesa.ts';
import { Refusal } from '../../lib/errors.ts';
import { answerLot, expireHolds } from './answer.ts';
import { cancelBooked, cancelByFarmer, reduceLot } from './change.ts';
import { handoverCode } from './code.ts';
import { handOver } from './handover.ts';
import { payOrder } from './pay.ts';
import { placeOrder } from './place.ts';

vi.setConfig({ testTimeout: 60_000 });
const { db, owner } = await testDatabase();

const step = fc.record({
  what: fc.constantFrom('pay', 'mpesa', 'expire', 'handover', 'buyerCancels', 'farmerCancels', 'reduce'),
  lot: fc.nat({ max: 1 }),
  /** Which way things go: M-Pesa's answer, or how long it is until the pickup. */
  luck: fc.constantFrom('good', 'bad', 'silent'),
  quantity: fc.integer({ min: 1, max: 20 }),
});

let people = 0;
async function order() {
  const { rows } = await owner.query<{ id: string }>(
    `INSERT INTO users (name, phone, ward_id, language, trust_level, rules_version, rules_accepted_at)
     VALUES ('Mnunuzi Mfano', $1, $2, 'en', 'trusted', 'test', now()) RETURNING id`,
    [`+2547110${String((people += 1)).padStart(5, '0')}`, WARDS.nairobi]);
  const buyerId = rows[0]?.id ?? '';
  const harvest = () => addHarvest(owner, {
    product: 'maize-dry', unit: 'sack_90kg', variety: 'White', grams: 90_000, quantity: 20, confirmed: true, priceCents: 333_300,
    from: 0, wardId: WARDS.tulimani,
  });
  const harvests = [await harvest(), await harvest()];
  const id = await placeOrder(db, testKeys, buyerId, {
    wardId: WARDS.nairobi, pickup: { day: addDays(todayInKenya(), 8), hour: 9 },
    lots: harvests.map((one) => ({ listingId: one.id, quantity: 13, pricePerUnitCents: 333_300 })),
  });
  const lots = await owner.query<{ id: string; farmer_id: string }>('SELECT id, farmer_id FROM lots WHERE order_id = $1 ORDER BY id', [id]);
  for (const lot of lots.rows) await answerLot(db, testKeys, lot.farmer_id, lot.id, true);
  return { id, buyerId, lots: lots.rows, listings: harvests.map((one) => one.id) };
}

test('whatever happens, in any order, the ledger explains every shilling', async () => {
  await fc.assert(
    fc.property(fc.array(step, { minLength: 4, maxLength: 14 }), async (steps) => {
      await owner.query('TRUNCATE ledger_lines, ledger_entries, payouts, refunds, payments CASCADE');
      const mpesa = new TestMpesa(db, owner);
      const { id, buyerId, lots, listings } = await order();
      const run = async ({ what, lot: which, luck, quantity }: (typeof steps)[number]) => {
        const lot = lots[which];
        if (!lot) return;
        // A late or an early moment, so that the rules of both are used.
        const isEarly = luck !== 'bad';
        if (what.endsWith('Cancels') || what === 'reduce') {
          await owner.query('UPDATE lots SET pickup_at = now() + make_interval(hours => $2) WHERE id = $1', [lot.id, isEarly ? 72 : 24]);
        }
        switch (what) {
          case 'pay': return payOrder(db, buyerId, id);
          case 'mpesa':
            mpesa.outcome = luck === 'bad' ? 'failed' : 'succeeded';
            mpesa.line = luck === 'silent' ? 'lost' : 'good';
            await mpesa.round();
            await mpesa.round();
            return;
          case 'expire':
            await owner.query('UPDATE orders SET payment_due_at = now() WHERE id = $1 AND payment_due_at IS NOT NULL', [id]);
            await expireHolds(db, testKeys);
            return;
          case 'handover': return handOver(db, testKeys, lot.farmer_id, lot.id, { code: handoverCode(testKeys, lot.id), quantity });
          case 'buyerCancels': return cancelBooked(db, testKeys, buyerId, id, lot.id, isEarly);
          case 'farmerCancels': return cancelByFarmer(db, testKeys, lot.farmer_id, lot.id, 'other');
          case 'reduce': return reduceLot(db, testKeys, lot.farmer_id, lot.id, quantity);
        }
      };
      // Most orders are paid, or there would be little to see. What is not allowed is refused, and changes nothing.
      for (const one of [{ what: 'pay', lot: 0, luck: 'good', quantity: 1 } as const, ...steps]) {
        await run(one).catch((error: unknown) => {
          if (!(error instanceof Refusal)) throw error;
        });
      }
      mpesa.outcome = 'succeeded';
      mpesa.line = 'good';
      await mpesa.settle();
      expect(mpesa.trouble.filter((one) => !one.includes('Timed out'))).toEqual([]);

      // What we hold is exactly what belongs to the lots that are still booked.
      const { rows: [sums] } = await owner.query<Record<'held' | 'fees' | 'failedOut' | 'failedBack' | 'paid' | 'sent', string>>(`
        SELECT coalesce(sum(deposit_cents) FILTER (WHERE status = 'booked'), 0) AS held,
               coalesce(sum(fee_cents) FILTER (WHERE status IN ('booked', 'completed', 'cancelled_by_buyer')), 0) AS fees,
               (SELECT coalesce(sum(amount_cents), 0) FROM payouts WHERE status = 'failed') AS "failedOut",
               (SELECT coalesce(sum(amount_cents), 0) FROM refunds WHERE status = 'failed') AS "failedBack",
               (SELECT coalesce(sum(amount_cents), 0) FROM payments WHERE status = 'succeeded') AS paid,
               (SELECT coalesce(sum(amount_cents), 0) FROM (SELECT amount_cents, status FROM payouts UNION ALL SELECT amount_cents, status FROM refunds) AS back
                WHERE status = 'succeeded') AS sent
        FROM lots WHERE order_id = $1`, [id]);
      if (!sums) throw new Error('No sums');
      const expected = {
        mpesa: Number(sums.paid) - Number(sums.sent),
        deposits_held: -Number(sums.held),
        fee_income: -Number(sums.fees),
        owed_to_farmers: -Number(sums.failedOut),
        owed_to_buyers: -Number(sums.failedBack),
      };
      expect(await balances(owner)).toEqual(Object.fromEntries(Object.entries(expected).filter(([, cents]) => cents !== 0)));
      expect(Object.values(expected).reduce((sum, cents) => sum + cents, 0)).toBe(0);

      // And the harvests know how much of them is promised.
      const { rows: promised } = await owner.query(`
        SELECT listings.id FROM listings LEFT JOIN lots ON lots.listing_id = listings.id
        WHERE listings.id = ANY($1::uuid[])
        GROUP BY listings.id
        HAVING quantity_held <> coalesce(sum(lots.quantity) FILTER (WHERE lots.status = 'accepted'), 0)
            OR quantity_booked <> coalesce(sum(lots.quantity) FILTER (WHERE lots.status IN ('booked', 'completed')), 0)`, [listings]);
      expect(promised).toEqual([]);
      await receiveSms(db);
    }),
    { numRuns: 25 },
  );
});
