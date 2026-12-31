import { todayInKenya, type Match, type MatchReason, type Search, type SearchResult } from '@mavuno/shared';
import { sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { readSettings } from '../admin/index.ts';
import { findProduct } from '../catalogue/index.ts';
import { centreOf, pointOf, readShown } from './shown.ts';

interface Ranked extends Record<string, unknown> {
  id: string;
  metres: number;
  closest: boolean;
  cheapest: boolean;
  has_all: boolean;
  total: number;
}

/**
 * How to count what the buyer needs. A sack has a known weight, so any unit will do and grams are compared.
 * A crate differs from farm to farm, so 10 crates can only be met by farmers who sell crates.
 */
async function needOf(db: Db, { productId, varietyId, quantity, unitId }: Search) {
  const product = await findProduct(db, productId);
  if (product?.status !== 'active') throw new Refusal(400, 'invalid_input', ['productId']);
  if (varietyId !== undefined && !product.varieties.some((one) => one.id === varietyId)) {
    throw new Refusal(400, 'invalid_input', ['varietyId']);
  }
  const limitKm = product.maxDistanceKm;
  if (quantity === undefined) return { limitKm, need: null, onlyUnit: null };
  const unit = product.units.find((one) => one.id === unitId);
  if (!unit) throw new Refusal(400, 'invalid_input', ['unitId']);
  return unit.grams === null
    ? { limitKm, need: quantity, onlyUnit: unit.id }
    : { limitKm, need: quantity * unit.grams, onlyUnit: null };
}

/** Finds what must be true for a match, and puts the best first. The weights are settings. */
async function rank(db: Db, search: Search, userId: string | null, count: number): Promise<Ranked[]> {
  const { limitKm, need, onlyUnit } = await needOf(db, search);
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
      SELECT id, trust_level,
             ST_Distance(ward_centre, ${here}) AS metres,
             price_per_unit_cents::float8 / unit_grams AS price,
             ${need === null ? sql`1::float8` : sql`${amount} / ${need}::float8`} AS share
      FROM searchable_listings
      WHERE product_id = ${search.productId}
        AND last_pickup_date >= ${search.from ?? todayInKenya()}
        ${search.to ? sql`AND harvest_from <= ${search.to}` : sql``}
        ${search.varietyId === undefined ? sql`` : sql`AND variety_id = ${search.varietyId}`}
        ${onlyUnit === null ? sql`` : sql`AND unit_id = ${onlyUnit}`}
        ${limitKm === null ? sql`` : sql`AND ST_DWithin(ward_centre, ${here}, ${limitKm * 1000})`}
        ${userId === null ? sql`` : sql`AND farmer_id <> ${userId}`}
    ), compared AS (
      SELECT *, min(metres) OVER () AS least_metres, min(price) OVER () AS least_price, count(*) OVER ()::int AS total
      FROM found
    )
    SELECT id, metres, total,
           total > 1 AND metres = least_metres AS closest,
           total > 1 AND price = least_price AS cheapest,
           ${need !== null}::boolean AND share >= 1 AS has_all
    FROM compared
    ORDER BY ${weights.match_weight_distance}::int * greatest(0, 1 - metres / ${farthest}::float8)
           + ${weights.match_weight_price}::int * least_price / price
           + ${weights.match_weight_reliability}::int
             * CASE trust_level WHEN 'trusted' THEN 1 WHEN 'verified' THEN 0.5 ELSE 0 END
           + ${weights.match_weight_quantity}::int * least(1, share) DESC,
           -- The older listing first, so that the order stays the same from one search to the next.
           id
    LIMIT ${count}`);
  return rows;
}

export async function search(db: Db, input: Search, userId: string | null): Promise<SearchResult> {
  const { search_results: count } = await readSettings(db, 'search_results');
  const ranked = await rank(db, input, userId, count);
  const shown = await readShown(db, ranked.map((row) => row.id));
  const matches = ranked.flatMap((row): Match[] => {
    const listing = shown.get(row.id);
    if (!listing) return [];
    const reasons: [MatchReason, boolean][] = [
      ['has_all', row.has_all],
      ['closest', row.closest],
      ['cheapest', row.cheapest],
      ['trusted', listing.trustLevel === 'trusted'],
      ['confirmed', listing.harvestConfirmed],
    ];
    return [
      {
        ...listing,
        distanceKm: Math.round(row.metres / 1000),
        reasons: reasons.filter(([, holds]) => holds).map(([reason]) => reason),
      },
    ];
  });
  return { total: ranked[0]?.total ?? 0, matches };
}
