import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { centsPerKg, formatCents, parseShillings } from './money.ts';

test.each([
  ['4000', 400_000],
  ['4,000', 400_000],
  ['12.5', 1250],
  ['12.05', 1205],
  ['KES 1,234,567.89', 123_456_789],
  ['0.29', 29],
  [' Ksh. 50 ', 5000],
])('reads %s', (text, cents) => {
  expect(parseShillings(text)).toBe(cents);
});

test.each(['', 'abc', '-5', '1.234', '1,00', '4 000', '1e3', '12.', '٣'])('refuses "%s"', (text) => {
  expect(parseShillings(text)).toBeNull();
});

test('any amount that is written can be read back', async () => {
  await fc.assert(
    fc.property(fc.integer({ min: 0, max: 99_999_999_999 }), (cents) => parseShillings(formatCents(cents)) === cents),
  );
});

test('compares prices by the kilogram', () => {
  expect(formatCents(centsPerKg(400_000, 90_000))).toBe('KES 44.44');
  expect(centsPerKg(4000, 1000)).toBe(4000);
});
