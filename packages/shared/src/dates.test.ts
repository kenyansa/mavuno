import { expect, test } from 'vitest';
import { addDays, mondayOf, todayInKenya } from './dates.ts';

test('the day changes at midnight in Kenya, not in London', () => {
  expect(todayInKenya(new Date('2026-03-14T20:59:59Z'))).toBe('2026-03-14');
  expect(todayInKenya(new Date('2026-03-14T21:00:00Z'))).toBe('2026-03-15');
});

test('days are added across months and leap years', () => {
  expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
});

test('finds the Monday of a week', () => {
  expect(mondayOf('2027-01-04')).toBe('2027-01-04');
  expect(mondayOf('2027-01-10')).toBe('2027-01-04');
  expect(mondayOf('2027-01-01')).toBe('2026-12-28');
});
