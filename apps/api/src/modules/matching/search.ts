import { todayInKenya, type Group, type Match, type MatchReason, type PublicListing, type Search, type SearchResult } from '@mavuno/shared';
import { sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { readSettings } from '../admin/index.ts';
import { findProduct } from '../catalogue/index.ts';
import { nearbyWards } from '../places/index.ts';
import { combine } from './combine.ts';
import { centreOf, pointOf, readShown } from './shown.ts';

interface Ranked extends Record<string, unknown> {
  id: string;
  farmer_id: string;
  ward_id: number;
  unit_grams: number;
  quantity_free: number;
  metres: number;
  closest: boolean;
  cheapest: boolean;
  has_all: boolean;
  total: number;
}

interface Need {
  limitKm: number | null;
  /** In grams, or in units when only one unit counts. Empty when the buyer did not say. */
  need: number | null;
  /** What one unit of those the buyer asked for adds to it. */
  perUnit: number;
  onlyUnit: number | null;
}

/**
 * How to count what the buyer needs. A sack has a known weight, so any unit will do and grams are compared.
 * A crate differs from farm to farm, so 10 crates can only be met by farmers who sell crates.
 */
async function needOf(db: Db, { productId, varietyId, quantity, unitId }: Search): Promise<Need> {
  const product = await findProduct(db, productId);
  if (product?.status !== 'active') throw new Refusal(400, 'invalid_input', ['productId']);
  if (varietyId !== undefined && !product.varieties.some((one) => one.id === varietyId)) {
    throw new Refusal(400, 'invalid_input', ['varietyId']);
  }
  const limitKm = product.maxDistanceKm;
  if (quantity === undefined) return { limitKm, need: null, perUnit: 1, onlyUnit: null };
  const unit = product.units.find((one) => one.id === unitId);
  if (!unit) throw new Refusal(400, 'invalid_input', ['unitId']);
  return unit.grams === null
    ? { limitKm, need: quantity, perUnit: 1, onlyUnit: unit.id }
    : { limitKm, need: quantity * unit.grams, perUnit: unit.grams, onlyUnit: null };
}

/** Finds what must be true for a match, and puts the best first. The weights are settings. */
async function rank(db: Db, search: Search, asked: Need, userId: string | null, count: number): Promise<Ranked[]> {
  const { limitKm, need, onlyUnit } = asked;
  const here = pointOf(await centreOf(db, search.wardId));
  const weights = await readSettings(
    db,
    'match_weight_distance',
    'match_weight_price',
    'match_weight_reliability',
    'match_weight_quantity',
    'match_far_km',
  );
  const farthest = (limitKm ?? weights.match_far_km) * 1000;
  const amount = onlyUnit === null ? sql`quantity_free::float8 * unit_grams` : sql`quantity_free::float8`;

  // Fractions are fine here: they only decide the order, and nobody pays them.
  const { rows } = await db.execute<Ranked>(sql`
    WITH found AS (
      SELECT id, farmer_id, ward_id, unit_grams, quantity_free, trust_level, kept, broken, strikes,
             ST_Distance(ward_centre, ${here}) AS metres,
             price_per_unit_cents::float8 / unit_grams AS price,
             ${need === null ? sql`1::float8` : sql`${amount} / ${need}::float8`} AS share
      FROM searchable_listings JOIN user_records ON user_id = farmer_id
      WHERE product_id = ${search.productId}
        AND last_pickup_date >= ${search.from ?? todayInKenya()}
        ${search.to ? sql`AND harvest_from <= ${search.to}` : sql``}
        ${search.varietyId === undefined ? sql`` : sql`AND variety_id = ${search.varietyId}`}
        ${onlyUnit === null ? sql`` : sql`AND unit_id = ${onlyUnit}`}
        ${limitKm === null ? sql`` : sql`AND ST_DWithin(ward_centre, ${here}, ${limitKm * 1000})`}
        -- In the demo, visitors find the harvests of their own cast, never of another.
        AND (cast_id IS NULL OR cast_id = cast_of(${userId}::uuid))
        ${userId === null ? sql`` : sql`AND farmer_id <> ${userId}`}
    ), compared AS (
      SELECT *, min(metres) OVER () AS least_metres, min(price) OVER () AS least_price, count(*) OVER ()::int AS total
      FROM found
    )
    SELECT id, farmer_id, ward_id, unit_grams, quantity_free, metres, total,
           total > 1 AND metres = least_metres AS closest,
           total > 1 AND price = least_price AS cheapest,
           ${need !== null}::boolean AND share >= 1 AS has_all
    FROM compared
    ORDER BY ${weights.match_weight_distance}::int * greatest(0, 1 - metres / ${farthest}::float8)
           + ${weights.match_weight_price}::int * least_price / price
           + ${weights.match_weight_reliability}::int
             -- Half for the badge, half for the record. Without a record it is in the middle, and one booking moves it only a little.
             * (CASE trust_level WHEN 'trusted' THEN 1 WHEN 'verified' THEN 0.5 ELSE 0 END + (kept + 1.0) / (kept + broken + 2)) / 2
             -- Each strike that still counts halves it, then thirds it.
             / (1 + strikes)
           + ${weights.match_weight_quantity}::int * least(1, share) DESC,
           -- The older listing first, so that the order stays the same from one search to the next.
           id
    LIMIT ${count}`);
  return rows;
}

/** The farmers whose harvests suit a buyer best, each once. */
export async function farmersWith(db: Db, search: Search, buyerId: string, count: number): Promise<string[]> {
  const ranked = await rank(db, search, await needOf(db, search), buyerId, count);
  return [...new Set(ranked.map((row) => row.farmer_id))];
}

function toMatch(row: Ranked, shown: Map<string, PublicListing>): Match | undefined {
  const listing = shown.get(row.id);
  if (!listing) return undefined;
  const reasons: [MatchReason, boolean][] = [
    ['has_all', row.has_all],
    ['closest', row.closest],
    ['cheapest', row.cheapest],
    ['trusted', listing.trustLevel === 'trusted'],
    ['confirmed', listing.harvestConfirmed],
  ];
  return {
    ...listing,
    distanceKm: Math.round(row.metres / 1000),
    reasons: reasons.filter(([, holds]) => holds).map(([reason]) => reason),
  };
}

/** The days on which everything can be collected in one trip, if there are any. */
function sharedDays(harvests: PublicListing[], { from, to }: Search): Group['days'] {
  // Days are written so that their order as text is their order in time.
  const first = [from ?? todayInKenya(), ...harvests.map((one) => one.harvestFrom)].toSorted().at(-1) ?? '';
  const last = [...(to ? [to] : []), ...harvests.map((one) => one.lastPickupDate)].toSorted()[0] ?? '';
  return first <= last ? { from: first, to: last } : null;
}

export async function search(db: Db, input: Search, userId: string | null): Promise<SearchResult> {
  const settings = await readSettings(db, 'search_results', 'combine_most_harvests', 'combine_within_km', 'combine_candidates');
  const asked = await needOf(db, input);
  const { need, perUnit, onlyUnit } = asked;
  const count = need === null ? settings.search_results : Math.max(settings.search_results, settings.combine_candidates);
  const ranked = await rank(db, input, asked, userId, count);

  // One harvest is no combination: it is in the list already.
  const combined =
    need === null || ranked.length < 2
      ? null
      : combine(
          ranked.map((row) => ({
            id: row.id,
            wardId: row.ward_id,
            perUnit: onlyUnit === null ? row.unit_grams : 1,
            free: row.quantity_free,
          })),
          need,
          settings.combine_most_harvests,
          await nearbyWards(db, [...new Set(ranked.map((row) => row.ward_id))], settings.combine_within_km),
        );
  const parts = combined && combined.parts.length > 1 ? combined.parts : [];

  const best = ranked.slice(0, settings.search_results);
  const shown = await readShown(db, [...new Set([...best, ...parts].map((one) => one.id))]);
  const matches = best.flatMap((row) => toMatch(row, shown) ?? []);
  const chosen = parts.flatMap(({ id, units }) => {
    const row = ranked.find((one) => one.id === id);
    const match = row && toMatch(row, shown);
    return match ? [{ match, farmerId: row.farmer_id, units, cents: units * match.pricePerUnitCents }] : [];
  });
  const isWhole = combined !== null && chosen.length > 1 && chosen.length === parts.length;
  return {
    total: ranked[0]?.total ?? 0,
    matches,
    group: isWhole
      ? {
          enough: combined.amount >= (need ?? 0),
          quantity: Math.min(input.quantity ?? 0, Math.floor(combined.amount / perUnit)),
          parts: chosen.map(({ match, units, cents }) => ({ match, units, cents })),
          farmers: new Set(chosen.map((one) => one.farmerId)).size,
          totalCents: chosen.reduce((sum, one) => sum + one.cents, 0),
          days: sharedDays(chosen.map((one) => one.match), input),
        }
      : null,
  };
}
