import { eq } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { constituencies, counties, wards } from './tables.ts';

export interface PlaceNames {
  ward: string;
  constituency: string;
  county: string;
}

export async function describeWard(db: Db, wardId: number): Promise<PlaceNames> {
  const [place] = await db
    .select({ ward: wards.name, constituency: constituencies.name, county: counties.name })
    .from(wards)
    .innerJoin(constituencies, eq(constituencies.id, wards.constituencyId))
    .innerJoin(counties, eq(counties.id, constituencies.countyId))
    .where(eq(wards.id, wardId));
  if (!place) throw new Error(`There is no ward ${wardId}.`);
  return place;
}
