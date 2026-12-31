/** A harvest that could be part of an order. */
export interface Candidate {
  id: string;
  wardId: number;
  /** What one unit adds: grams, or 1 when only units of one kind are counted. */
  perUnit: number;
  /** Units that can be booked. */
  free: number;
}
export interface Combination {
  parts: { id: string; units: number }[];
  /** What they bring together. At least what is needed, unless there is not enough. */
  amount: number;
}

const amountOf = (one: Candidate): number => one.free * one.perUnit;
const total = (some: readonly Candidate[]): number => some.reduce((sum, one) => sum + amountOf(one), 0);

/**
 * Puts together the best-ranked harvests that have enough, in as few stops as possible, all near the first.
 *
 * The first is the best-ranked one whose neighbours can fill the order. If there is none, it is the one
 * that comes closest, so that the buyer still sees what can be had.
 */
export function combine(
  ranked: readonly Candidate[],
  need: number,
  most: number,
  isNear: (firstWard: number, otherWard: number) => boolean,
): Combination | null {
  const largestFirst = ranked.toSorted((a, b) => amountOf(b) - amountOf(a));
  const largestNear = (first: Candidate) =>
    largestFirst.filter((one) => one !== first && isNear(first.wardId, one.wardId)).slice(0, most - 1);

  let first: Candidate | undefined;
  let within = 0;
  for (const one of ranked) {
    const amount = Math.min(need, total([one, ...largestNear(one)]));
    if (amount > within) [first, within] = [one, amount];
    if (within === need) break;
  }
  if (!first) return null;

  let stops = 1;
  const largest = largestNear(first);
  while (total([first, ...largest.slice(0, stops - 1)]) < within) stops += 1;
  return share(choose(first, ranked, largestFirst, within, stops, isNear), need);
}

/** Of all ways to reach the goal in this many stops, prefers whoever ranks best. */
function choose(
  first: Candidate,
  ranked: readonly Candidate[],
  largestFirst: readonly Candidate[],
  goal: number,
  stops: number,
  isNear: (firstWard: number, otherWard: number) => boolean,
): Candidate[] {
  const chosen = [first];
  const waiting = new Set(ranked.filter((one) => one !== first && isNear(first.wardId, one.wardId)));
  for (const one of [...waiting]) {
    if (chosen.length === stops) break;
    waiting.delete(one);
    // Taken only if the largest of the rest could still make up the difference.
    const rest = largestFirst.filter((other) => waiting.has(other)).slice(0, stops - chosen.length - 1);
    if (total([...chosen, one, ...rest]) >= goal) chosen.push(one);
  }
  return chosen;
}

/** Decides how much comes from each. Only whole units, so the last may bring a little more than was asked for. */
function share(chosen: Candidate[], need: number): Combination {
  let missing = need;
  const parts = chosen.map((one) => {
    const units = Math.min(one.free, Math.ceil(Math.max(0, missing) / one.perUnit));
    missing -= units * one.perUnit;
    return { id: one.id, units };
  });
  return { parts: parts.filter((part) => part.units > 0), amount: need - missing };
}
