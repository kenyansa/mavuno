import type { Point, WardPlace } from '@mavuno/shared';
import { asc, eq, inArray, sql } from 'drizzle-orm';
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

/** Several at once, by the ID of the ward. */
export async function describeWards(db: Db, wardIds: number[]): Promise<Map<number, WardPlace>> {
  const places = await db
    .select(wardPlace)
    .from(wards)
    .innerJoin(constituencies, eq(constituencies.id, wards.constituencyId))
    .innerJoin(counties, eq(counties.id, constituencies.countyId))
    .where(inArray(wards.id, wardIds));
  return new Map(places.map((place) => [place.wardId, place]));
}

/** The middle of each ward, which is public. */
export async function wardCentres(db: Db, wardIds: number[]): Promise<Map<number, Point>> {
  const { rows } = await db.execute<{ id: number; latitude: number; longitude: number }>(sql`
    SELECT id, ST_Y(centre::geometry) AS latitude, ST_X(centre::geometry) AS longitude
    FROM wards WHERE ${inArray(wards.id, wardIds)}`);
  return new Map(rows.map(({ id, latitude, longitude }) => [id, { latitude, longitude }]));
}

export const wardCentre = async (db: Db, wardId: number): Promise<Point | undefined> =>
  (await wardCentres(db, [wardId])).get(wardId);

/** The name of each county, and the middle of its wards: near enough for a map of the country. */
export async function countyCentres(db: Db, countyIds: number[]): Promise<Map<number, { name: string } & Point>> {
  const { rows } = await db.execute<{ id: number; name: string; latitude: number; longitude: number }>(sql`
    SELECT counties.id, counties.name, ST_Y(ST_Centroid(ST_Collect(wards.centre::geometry))) AS latitude,
           ST_X(ST_Centroid(ST_Collect(wards.centre::geometry))) AS longitude
    FROM counties
    JOIN constituencies ON constituencies.county_id = counties.id
    JOIN wards ON wards.constituency_id = constituencies.id
    WHERE ${inArray(counties.id, countyIds)}
    GROUP BY counties.id, counties.name`);
  return new Map(rows.map(({ id, ...place }) => [id, place]));
}

export async function describeWard(db: Db, wardId: number): Promise<WardPlace> {
  const place = (await describeWards(db, [wardId])).get(wardId);
  if (!place) throw new Error(`There is no ward ${wardId}.`);
  return place;
}

/** Tells which of these wards are near each other, from centre to centre. */
export async function nearbyWards(db: Db, wardIds: number[], km: number): Promise<(a: number, b: number) => boolean> {
  const { rows } = await db.execute<{ a: number; b: number }>(sql`
    SELECT a.id AS a, b.id AS b
    FROM wards a JOIN wards b ON ST_DWithin(a.centre, b.centre, ${km * 1000})
    WHERE ${inArray(sql`a.id`, wardIds)} AND ${inArray(sql`b.id`, wardIds)}`);
  const pairs = new Set(rows.map((row) => `${row.a} ${row.b}`));
  return (a, b) => pairs.has(`${a} ${b}`);
}

export async function countyNames(db: Db, ids: number[]): Promise<{ id: number; name: string }[]> {
  return db.select({ id: counties.id, name: counties.name }).from(counties).where(inArray(counties.id, ids)).orderBy(asc(counties.name));
}
