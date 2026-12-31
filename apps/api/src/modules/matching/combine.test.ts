import * as fc from 'fast-check';
import { expect, test } from 'vitest';
import { combine, type Candidate } from './combine.ts';

const everywhere = () => true;
const sacks = (id: string, free: number, wardId = 1): Candidate => ({ id, free, wardId, perUnit: 1 });

test('takes the best-ranked until there is enough, and only what is needed from the last', () => {
  const ranked = [sacks('a', 40), sacks('b', 40), sacks('c', 40), sacks('d', 40)];
  expect(combine(ranked, 100, 8, everywhere)).toEqual({
    parts: [{ id: 'a', units: 40 }, { id: 'b', units: 40 }, { id: 'c', units: 20 }],
    amount: 100,
  });
});

test('makes fewer stops rather than following the order blindly', () => {
  const ranked = [sacks('a', 40), sacks('small', 5), sacks('b', 60)];
  expect(combine(ranked, 100, 8, everywhere)?.parts).toEqual([{ id: 'a', units: 40 }, { id: 'b', units: 60 }]);
});

test('stays near the first, and starts elsewhere if the first has too few neighbours', () => {
  const near = (first: number, other: number) => Math.abs(first - other) <= 1;
  const ranked = [sacks('alone', 50, 1), sacks('b', 60, 5), sacks('c', 50, 6), sacks('too far', 90, 9)];
  expect(combine(ranked, 100, 8, near)?.parts.map((part) => part.id)).toEqual(['b', 'c']);
});

test('gives the most there is when there is not enough', () => {
  const ranked = [sacks('a', 10), sacks('b', 30), sacks('c', 20)];
  expect(combine(ranked, 100, 2, everywhere)).toEqual({ parts: [{ id: 'b', units: 30 }, { id: 'c', units: 20 }], amount: 50 });
  expect(combine([], 100, 8, everywhere)).toBeNull();
});

test('counts weight, in whole units', () => {
  const ranked: Candidate[] = [
    { id: 'sacks', wardId: 1, perUnit: 90_000, free: 2 },
    { id: 'bags', wardId: 1, perUnit: 50_000, free: 10 },
  ];
  // 270 kg: two sacks of 90 kg, and two bags of 50 kg for the last 90 kg.
  expect(combine(ranked, 270_000, 8, everywhere)).toEqual({
    parts: [{ id: 'sacks', units: 2 }, { id: 'bags', units: 2 }],
    amount: 280_000,
  });
});

/** Every group that begins with one harvest and stays near it. */
function groupsOf(ranked: Candidate[], most: number, near: (a: number, b: number) => boolean): Candidate[][] {
  const groups: Candidate[][] = [];
  for (const first of ranked) {
    const others = ranked.filter((one) => one !== first && near(first.wardId, one.wardId));
    for (let mask = 0; mask < 2 ** others.length; mask++) {
      const group = [first, ...others.filter((_, index) => mask & (1 << index))];
      if (group.length <= most) groups.push(group);
    }
  }
  return groups;
}

test('agrees with trying every possible group', async () => {
  const candidate = fc.record({
    wardId: fc.integer({ min: 1, max: 6 }),
    perUnit: fc.constantFrom(1, 5, 9),
    free: fc.integer({ min: 1, max: 20 }),
  });
  const near = (a: number, b: number) => Math.abs(a - b) <= 2;
  await fc.assert(
    fc.property(
      fc.array(candidate, { minLength: 1, maxLength: 6 }),
      fc.integer({ min: 1, max: 300 }),
      fc.integer({ min: 1, max: 4 }),
      (some, need, most) => {
        const ranked = some.map((one, index) => ({ ...one, id: String(index) }));
        const found = combine(ranked, need, most, near);
        const amount = (group: Candidate[]) => group.reduce((sum, one) => sum + one.free * one.perUnit, 0);
        const groups = groupsOf(ranked, most, near);

        const parts = found?.parts.map(({ id, units }) => ({ units, one: ranked[Number(id)] })) ?? [];
        // Never more than a farmer has, never the same harvest twice, never more stops than allowed.
        expect(parts.every(({ units, one }) => one && units >= 1 && units <= one.free)).toBe(true);
        expect(new Set(found?.parts.map((part) => part.id)).size).toBe(parts.length);
        expect(parts.length).toBeLessThanOrEqual(most);
        expect(parts.reduce((sum, { units, one }) => sum + units * (one?.perUnit ?? 0), 0)).toBe(found?.amount);
        // Enough whenever that is possible, and otherwise as much as possible.
        const possible = Math.max(...groups.map(amount));
        if (possible >= need) expect(found?.amount).toBeGreaterThanOrEqual(need);
        else expect(found?.amount).toBe(possible);
        // No group with the same start could do it in fewer stops.
        const goal = Math.min(need, possible);
        const sameStart = groups.filter((group) => group[0] === parts[0]?.one && amount(group) >= goal);
        expect(parts.length).toBe(Math.min(...sameStart.map((group) => group.length)));
      },
    ),
    { numRuns: 300 },
  );
});
