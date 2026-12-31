import type { WardPlace } from '@mavuno/shared';
import { eq } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { constituencies, counties, wards } from './tables.ts';

export const wardPlace = {
  countyId: counties.id,
  constituencyId: constituencies.id,
  wardId: wards.id,
  county: counties.name,
  constituency: constituencies.name,
  ward: wards.name,
};

export async function describeWard(db: Db, wardId: number): Promise<WardPlace> {
  const [place] = await db
    .select(wardPlace)
    .from(wards)
    .innerJoin(constituencies, eq(constituencies.id, wards.constituencyId))
    .innerJoin(counties, eq(counties.id, constituencies.countyId))
    .where(eq(wards.id, wardId));
  if (!place) throw new Error(`There is no ward ${wardId}.`);
  return place;
}
