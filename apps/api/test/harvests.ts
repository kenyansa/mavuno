import { randomInt } from 'node:crypto';
import { addDays, todayInKenya } from '@mavuno/shared';
import type { Pool } from 'pg';

/** Some real wards, with their distance from Nairobi Central. */
export const WARDS = {
  nairobi: 1439, // 0 km
  tulimani: 411, // 73 km
  mbooni: 412, // 79 km
  kithungo: 413, // 85 km
  kisumu: 1190, // 261 km
  busia: 1140, // 347 km
  mombasa: 30, // 439 km
  mandera: 210, // 627 km
} as const;

export interface Harvest {
  product: string;
  unit: string;
  variety?: string;
  wardId: number;
  quantity: number;
  /** Already promised to others. */
  booked?: number;
  /** Of one unit. */
  priceCents: number;
  grams: number;
  confirmed?: boolean;
  status?: string;
  /** Days from today. */
  from?: number;
  lastPickup?: number;
  trust?: 'new' | 'verified' | 'trusted';
  /** Another harvest of the same farmer. */
  farmerId?: string;
}

/** Puts a published harvest straight into the database, with a made-up farmer. The way through the API has tests of its own. */
export async function addHarvest(owner: Pick<Pool, 'query'>, harvest: Harvest): Promise<{ id: string; farmerId: string; farmId: string }> {
  const { from = 5, lastPickup = 20, confirmed = false, booked = 0 } = harvest;
  const day = (days: number) => addDays(todayInKenya(), days);
  const farmer = harvest.farmerId
    ? { rows: [{ id: harvest.farmerId }] }
    : await owner.query<{ id: string }>(
        `INSERT INTO users (name, phone, ward_id, language, trust_level, rules_version, rules_accepted_at)
         VALUES ('Mkulima Mfano', $1, $2, 'sw', $3, 'test', now()) RETURNING id`,
        [`+2541${randomInt(1e8).toString().padStart(8, '0')}`, harvest.wardId, harvest.trust ?? 'new'],
      );
  const farmerId = farmer.rows[0]?.id ?? '';
  // The pin is somewhere else than the centre of the ward, so that a test can tell which was used.
  const farm = await owner.query<{ id: string }>(
    `INSERT INTO farms (owner_id, ward_id, pin)
     SELECT $1, id, ST_Project(centre, 7000, 1) FROM wards WHERE id = $2 RETURNING id`,
    [farmerId, harvest.wardId],
  );
  const farmId = farm.rows[0]?.id ?? '';
  const bookable = confirmed ? harvest.quantity : Math.floor(harvest.quantity * 0.8);
  const listing = await owner.query<{ id: string }>(
    `INSERT INTO listings (farmer_id, farm_id, product_id, variety_id, unit_id, unit_grams, price_per_unit_cents,
                           quantity_estimated, quantity_bookable, quantity_booked, harvest_from, harvest_to,
                           last_pickup_date, harvest_confirmed_at, declared_at, status)
     SELECT $1, $2, p.id, v.id, u.id, $6, $7, $8, $9, $10, $11, $12, $13, $14, now(), $15
     FROM products p
     JOIN units u ON u.product_id = p.id AND u.code = $4
     LEFT JOIN varieties v ON v.product_id = p.id AND v.name_en = $5
     WHERE p.slug = $3 RETURNING id`,
    [
      farmerId, farmId, harvest.product, harvest.unit, harvest.variety ?? null, harvest.grams, harvest.priceCents,
      harvest.quantity, bookable, booked, day(from), day(Math.max(from, lastPickup - 5)), day(lastPickup),
      confirmed ? new Date() : null, harvest.status ?? 'active',
    ],
  );
  const id = listing.rows[0]?.id;
  if (!id) throw new Error(`No ${harvest.product} by the ${harvest.unit}`);
  return { id, farmerId, farmId };
}
