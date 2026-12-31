import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { orderStage, pickupTime, placeOrderSchema, withCharges } from './orders.ts';

const rates = { feeRateBps: 300, feeMinimumCents: 5000, depositRateBps: 1000 };

test('the example in the plan: 10 sacks at KES 4,000', () => {
  expect(withCharges([{ quantity: 10, pricePerUnitCents: 400_000 }], rates)).toMatchObject([{ depositCents: 400_000, feeCents: 120_000 }]);
});

test('the example in the database guide: two farmers', () => {
  const lots = [{ quantity: 6, pricePerUnitCents: 120_000 }, { quantity: 4, pricePerUnitCents: 125_000 }];
  expect(withCharges(lots, rates)).toMatchObject([
    { depositCents: 72_000, feeCents: 21_600 },
    { depositCents: 50_000, feeCents: 15_000 },
  ]);
});

test('the smallest fee is for the whole order, not for each farmer', () => {
  const lots = [1, 2, 3].map(() => ({ quantity: 1, pricePerUnitCents: 10_000 }));
  expect(withCharges(lots, rates).reduce((sum, lot) => sum + lot.feeCents, 0)).toBe(5000);
});

test('any order: whole shillings, and the shares add up to the fee', async () => {
  const lot = fc.record({ quantity: fc.integer({ min: 1, max: 500 }), pricePerUnitCents: fc.integer({ min: 1, max: 1_000_000 }) });
  await fc.assert(
    fc.property(fc.array(lot, { minLength: 1, maxLength: 8 }), fc.integer({ min: 0, max: 2000 }), (lots, feeRateBps) => {
      const charges = withCharges(lots, { ...rates, feeRateBps });
      const value = lots.reduce((sum, one) => sum + one.quantity * one.pricePerUnitCents, 0);
      const fee = charges.reduce((sum, one) => sum + one.feeCents, 0);
      expect(fee).toBe(Math.max(5000, Math.round((value * feeRateBps) / 1_000_000) * 100));
      for (const one of charges) {
        expect(one.feeCents).toBeGreaterThanOrEqual(0);
        expect(one.depositCents).toBeGreaterThanOrEqual(100);
        expect([one.feeCents % 100, one.depositCents % 100]).toEqual([0, 0]);
      }
    }),
  );
});

test('an order is where its slowest lot is', () => {
  expect(orderStage(['offered', 'accepted'])).toBe('waiting');
  expect(orderStage(['accepted', 'declined'])).toBe('to_pay');
  expect(orderStage(['booked', 'completed'])).toBe('booked');
  expect(orderStage(['completed', 'cancelled_by_farmer'])).toBe('ended');
});

test('a pickup is in Kenyan time', () => {
  expect(pickupTime({ day: '2027-01-12', hour: 9 }).toISOString()).toBe('2027-01-12T06:00:00.000Z');
});

test('the same harvest cannot be in an order twice', () => {
  const lot = { listingId: '0195d2a0-0000-7000-8000-000000000001', quantity: 1, pricePerUnitCents: 100 };
  const order = { wardId: 1, pickup: { day: '2027-01-12', hour: 9 } };
  expect(placeOrderSchema.safeParse({ ...order, lots: [lot] }).success).toBe(true);
  expect(placeOrderSchema.safeParse({ ...order, lots: [lot, lot] }).success).toBe(false);
});
