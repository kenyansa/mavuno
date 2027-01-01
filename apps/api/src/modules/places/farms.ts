import type { Farm, Point, SaveFarm, WardPlace } from '@mavuno/shared';
import { and, asc, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { readSettings } from '../admin/index.ts';
import { audit } from '../audit/index.ts';
import { wardPlace } from './describe.ts';
import { constituencies, counties, farms, wards } from './tables.ts';

/** A farmer's own farms, with their pins. Never use this for what someone else will see. */
export async function ownFarms(db: Db, ownerId: string): Promise<Farm[]> {
  const rows = await db
    .select({
      id: farms.id,
      name: farms.name,
      place: wardPlace,
      latitude: sql<number | null>`ST_Y(farms.pin::geometry)`,
      longitude: sql<number | null>`ST_X(farms.pin::geometry)`,
      verifiedAt: farms.verifiedAt,
    })
    .from(farms)
    .innerJoin(wards, eq(wards.id, farms.wardId))
    .innerJoin(constituencies, eq(constituencies.id, wards.constituencyId))
    .innerJoin(counties, eq(counties.id, constituencies.countyId))
    .where(eq(farms.ownerId, ownerId))
    .orderBy(asc(farms.id));
  return rows.map(({ latitude, longitude, verifiedAt, ...farm }) => ({
    ...farm,
    pin: latitude === null || longitude === null ? null : { latitude, longitude },
    verified: verifiedAt !== null,
  }));
}

/** The ward of each farm, which everyone may see. */
export async function farmPlaces(db: Db, farmIds: string[]): Promise<Map<string, WardPlace>> {
  const rows = await db
    .select({ id: farms.id, place: wardPlace })
    .from(farms)
    .innerJoin(wards, eq(wards.id, farms.wardId))
    .innerJoin(constituencies, eq(constituencies.id, wards.constituencyId))
    .innerJoin(counties, eq(counties.id, constituencies.countyId))
    .where(inArray(farms.id, farmIds));
  return new Map(rows.map(({ id, place }) => [id, place]));
}

/** Exactly where farms are. Only for a buyer who has paid a deposit. */
export async function farmPins(db: Db, farmIds: string[]): Promise<Map<string, Point>> {
  const { rows } = await db.execute<{ id: string } & Point & Record<string, unknown>>(sql`
    SELECT id, ST_Y(pin::geometry) AS latitude, ST_X(pin::geometry) AS longitude
    FROM farms WHERE pin IS NOT NULL AND ${inArray(farms.id, farmIds)}`);
  return new Map(rows.map(({ id, latitude, longitude }) => [id, { latitude, longitude }]));
}

const toPin = (pin: Point | null) =>
  pin ? sql`ST_MakePoint(${pin.longitude}, ${pin.latitude})::geography` : sql`NULL::geography`;

async function checkPlace(db: Db, { wardId, pin }: SaveFarm): Promise<void> {
  const { pin_max_km_from_ward: maxKm } = await readSettings(db, 'pin_max_km_from_ward');
  const { rows } = await db.execute<{ near: boolean | null }>(
    sql`SELECT ST_DWithin(centre, ${toPin(pin)}, ${maxKm * 1000}) AS near FROM wards WHERE id = ${wardId}`,
  );
  if (!rows[0]) throw new Refusal(400, 'invalid_input', ['wardId']);
  if (rows[0].near === false) throw new Refusal(400, 'pin_too_far', ['pin']);
}

export async function addFarm(db: Db, ownerId: string, farm: SaveFarm, /** An agent may do it for them. */ actorId = ownerId): Promise<string> {
  await checkPlace(db, farm);
  const { farms_per_user: limit } = await readSettings(db, 'farms_per_user');
  return db.transaction(async (tx) => {
    // One person's farms wait for each other, or many at once would all pass the limit.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('farms ' || ${ownerId}::text, 0))`);
    if ((await tx.$count(farms, eq(farms.ownerId, ownerId))) >= limit) throw new Refusal(409, 'too_many_farms');
    const { rows } = await tx.execute<{ id: string }>(sql`
      INSERT INTO farms (owner_id, ward_id, name, pin)
      VALUES (${ownerId}, ${farm.wardId}, ${farm.name}, ${toPin(farm.pin)}) RETURNING id`);
    const id = rows[0]?.id ?? '';
    // The audit log says that there is a pin, never where.
    await audit(tx, {
      actorId,
      action: 'farm.added',
      entityType: 'farm',
      entityId: id,
      details: { wardId: farm.wardId, hasPin: farm.pin !== null },
    });
    return id;
  });
}

export async function changeFarm(db: Db, ownerId: string, id: string, farm: SaveFarm): Promise<void> {
  await checkPlace(db, farm);
  await db.transaction(async (tx) => {
    const { rows } = await tx.execute<{ was_verified: boolean; moved: boolean }>(sql`
      SELECT verified_at IS NOT NULL AS was_verified,
             ward_id <> ${farm.wardId} OR pin IS DISTINCT FROM ${toPin(farm.pin)} AS moved
      FROM farms WHERE id = ${id} AND owner_id = ${ownerId} FOR UPDATE`);
    const before = rows[0];
    if (!before) throw new Refusal(404, 'not_found');
    // An agent verified the old place. The new one has not been seen by anyone.
    const verification = before.moved ? sql`, verified_by = NULL, verified_at = NULL` : sql``;
    await tx.execute(sql`
      UPDATE farms SET ward_id = ${farm.wardId}, name = ${farm.name}, pin = ${toPin(farm.pin)}${verification}
      WHERE id = ${id}`);
    await audit(tx, {
      actorId: ownerId,
      action: 'farm.changed',
      entityType: 'farm',
      entityId: id,
      details: { moved: before.moved, lostVerification: before.moved && before.was_verified },
    });
  });
}

export interface UnverifiedFarm {
  id: string;
  place: WardPlace;
  hasPin: boolean;
  createdAt: Date;
}
/** Farms in these counties that nobody has checked, the oldest first. */
export async function unverifiedFarms(db: Db, countyIds: number[], exceptOwners: string[]): Promise<UnverifiedFarm[]> {
  return db
    .select({ id: farms.id, place: wardPlace, hasPin: sql<boolean>`farms.pin IS NOT NULL`, createdAt: farms.createdAt })
    .from(farms)
    .innerJoin(wards, eq(wards.id, farms.wardId))
    .innerJoin(constituencies, eq(constituencies.id, wards.constituencyId))
    .innerJoin(counties, eq(counties.id, constituencies.countyId))
    .where(and(inArray(counties.id, countyIds), isNull(farms.verifiedAt), notInArray(farms.ownerId, exceptOwners)))
    .orderBy(asc(farms.id))
    .limit(200);
}

export async function oneFarm(db: Db, id: string): Promise<{ ownerId: string; place: WardPlace } | null> {
  const [farm] = await db.select({ ownerId: farms.ownerId }).from(farms).where(eq(farms.id, id));
  const place = (await farmPlaces(db, [id])).get(id);
  return farm && place ? { ownerId: farm.ownerId, place } : null;
}

/** False if someone else was faster. The database refuses the agent who signed up the owner (rule S3). */
export async function markVerified(tx: Db, id: string, agentId: string): Promise<boolean> {
  const { rowCount } = await tx.execute(sql`UPDATE farms SET verified_by = ${agentId}, verified_at = now() WHERE id = ${id} AND verified_at IS NULL`);
  return (rowCount ?? 0) > 0;
}
