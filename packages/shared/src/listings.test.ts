import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import type { Question } from './catalogue.ts';
import { bookableQuantity, wrongAnswers } from './listings.ts';

const words = { en: 'x', sw: 'x' };
const questions: Question[] = [
  { key: 'drying', type: 'choice', required: true, ...words, options: [{ value: 'sun', ...words }, { value: 'field', ...words }] },
  { key: 'moisture', type: 'number', required: false, ...words, min: 5, max: 40 },
  { key: 'picked_on', type: 'date', required: false, ...words },
];

describe('answers', () => {
  test('are accepted when they fit, and optional ones may be missing', () => {
    expect(wrongAnswers(questions, { drying: 'sun' })).toEqual([]);
    expect(wrongAnswers(questions, { drying: 'field', moisture: 13.5, picked_on: '2026-03-14' })).toEqual([]);
  });

  test('are refused when missing, wrong, or to no question', () => {
    expect(wrongAnswers(questions, {})).toEqual(['drying']);
    expect(wrongAnswers(questions, { drying: 'oven', moisture: 50, picked_on: 'soon' })).toEqual(['drying', 'moisture', 'picked_on']);
    expect(wrongAnswers(questions, { drying: 'sun', moisture: '12' })).toEqual(['moisture']);
    expect(wrongAnswers(questions, { drying: 'sun', phone: '0712345678' })).toEqual(['phone']);
  });
});

test('40 sacks: 32 before the harvest is confirmed, and 40 after', () => {
  expect(bookableQuantity(40, false, 80)).toBe(32);
  expect(bookableQuantity(40, true, 80)).toBe(40);
});

test('never more than the estimate, never a part of a unit', async () => {
  await fc.assert(
    fc.property(fc.integer({ min: 1, max: 1_000_000 }), fc.boolean(), fc.integer({ min: 1, max: 100 }), (estimated, confirmed, percent) => {
      const bookable = bookableQuantity(estimated, confirmed, percent);
      return Number.isInteger(bookable) && bookable >= 0 && bookable <= estimated;
    }),
  );
});
