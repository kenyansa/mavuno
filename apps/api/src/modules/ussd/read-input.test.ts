import { expect, test } from 'vitest';
import { readCount, readDay } from './read-input.ts';

test('reads a day in the year that makes sense', () => {
  expect(readDay('0502', '2027-01-20')).toBe('2027-02-05');
  expect(readDay('5/2', '2027-01-20')).toBe('2027-02-05');
  // It began last month, over the end of the year.
  expect(readDay('2812', '2027-01-20')).toBe('2026-12-28');
  // Long ago, so next year's harvest is meant.
  expect(readDay('0110', '2027-12-20')).toBe('2028-10-01');
  expect(readDay('2902', '2027-12-20')).toBe('2028-02-29');
});

test('refuses what is no day', () => {
  for (const typed of ['', '3102', '0013', '0500', '52', 'kesho', '050227', '5/2/27']) expect(readDay(typed, '2027-01-20')).toBeNull();
});

test('reads whole numbers', () => {
  expect(readCount('40')).toBe(40);
  for (const typed of ['0', '-4', '4.5', 'nne', '', '12345678']) expect(readCount(typed)).toBeNull();
});
