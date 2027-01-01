import { addDays, mondayOf, todayInKenya, type HarvestMap } from '@mavuno/shared';
import { sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { readSettings } from '../admin/index.ts';
import { findProduct } from '../catalogue/index.ts';
import { countyCentres } from '../places/index.ts';

/** How much of a product can be had, by county and by the week in which its harvest begins. */
export async function harvestMap(db: Db, productId: number): Promise<HarvestMap> {
  if ((await findProduct(db, productId))?.status !== 'active') throw new Refusal(400, 'invalid_input', ['productId']);
  const { harvest_map_weeks: count, harvest_map_fewest_farmers: fewest } = await readSettings(
    db,
    'harvest_map_weeks',
    'harvest_map_fewest_farmers',
  );
  const thisWeek = mondayOf(todayInKenya());
  const weeks = Array.from({ length: count }, (_, index) => addDays(thisWeek, index * 7));

  // What was harvested earlier and is still there counts for this week.
  const { rows } = await db.execute<{ week: string; county_id: number; farmers: number; kg: string }>(sql`
    SELECT date_trunc('week', greatest(harvest_from, ${thisWeek}::date)::timestamp)::date::text AS week,
           county_id, count(DISTINCT farmer_id)::int AS farmers,
           round(sum(quantity_free::numeric * unit_grams) / 1000) AS kg
    FROM searchable_listings
    WHERE product_id = ${productId} AND cast_id IS NULL AND harvest_from < ${addDays(thisWeek, count * 7)}
    GROUP BY 1, 2
    HAVING count(DISTINCT farmer_id) >= ${fewest}
    ORDER BY sum(quantity_free::numeric * unit_grams) DESC, county_id`);

  const places = await countyCentres(db, [...new Set(rows.map((row) => row.county_id))]);
  return {
    fewestFarmers: fewest,
    weeks: weeks.map((from) => ({
      from,
      counties: rows.flatMap((row) => {
        const place = places.get(row.county_id);
        return row.week === from && place ? [{ id: row.county_id, ...place, farmers: row.farmers, kg: Number(row.kg) }] : [];
      }),
    })),
  };
}
