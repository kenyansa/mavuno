import type { farmDetailsSchema, farmToVerifySchema, RegisterFarmer, VerifyFarm } from '@mavuno/shared';
import type { z } from 'zod';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { brokenConstraint, Refusal } from '../../lib/errors.ts';
import { addFarmer, peopleIn, registeredBy, tell } from '../accounts/index.ts';
import { readSettings } from '../admin/index.ts';
import { audit } from '../audit/index.ts';
import { addFarm, describeWards, farmPins, markVerified, oneFarm, unverifiedFarms } from '../places/index.ts';
import { refreshTrust } from '../trust/index.ts';
import { countiesOf } from './counties.ts';

const countyIds = async (db: Db, agentId: string) => (await countiesOf(db, agentId)).map((county) => county.id);

/**
 * Signs up a farmer, with a first farm. The phone number is not proven yet: that happens when the farmer
 * signs in with a code, or dials our number. Until then nothing can be listed, so nothing can go wrong with it.
 */
export async function registerFarmer(db: Db, keys: Keys, agentId: string, { pin, rulesAccepted: _, ...person }: RegisterFarmer): Promise<void> {
  const place = (await describeWards(db, [person.wardId])).get(person.wardId);
  if (!place) throw new Refusal(400, 'invalid_input', ['wardId']);
  if (!(await countyIds(db, agentId)).includes(place.countyId)) throw new Refusal(403, 'not_your_county', ['wardId']);
  await db.transaction(async (tx) => {
    const farmerId = await addFarmer(tx, agentId, person);
    await addFarm(tx, farmerId, { name: null, wardId: person.wardId, pin }, agentId);
    const { support_phone: phone } = await readSettings(tx, 'support_phone');
    await tell(tx, keys, farmerId, 'farmer_registered', farmerId, { phone }, null);
  });
}

/** Farms in the agent's counties that someone should look at, without those of farmers they signed up (rule S3). */
export async function farmsToVerify(db: Db, agentId: string): Promise<z.infer<typeof farmToVerifySchema>[]> {
  const farms = await unverifiedFarms(db, await countyIds(db, agentId), await registeredBy(db, agentId));
  return farms.map(({ createdAt, ...farm }) => ({ ...farm, createdAt: createdAt.toISOString() }));
}

/** A farm that this agent may look at. Any other is not there. */
async function farmInReach(db: Db, agentId: string, farmId: string) {
  const farm = await oneFarm(db, farmId);
  if (!farm || !(await countyIds(db, agentId)).includes(farm.place.countyId)) throw new Refusal(404, 'not_found');
  return farm;
}

/** Who to call and where to go, for a reason that is written down (rule S5). */
export async function openFarm(db: Db, agentId: string, farmId: string, reason: string): Promise<z.infer<typeof farmDetailsSchema>> {
  return db.transaction(async (tx) => {
    const { ownerId } = await farmInReach(tx, agentId, farmId);
    if ((await registeredBy(tx, agentId)).includes(ownerId)) throw new Refusal(403, 'needs_other_person');
    const farmer = (await peopleIn(tx, [ownerId])).get(ownerId);
    if (!farmer) throw new Refusal(404, 'not_found');
    await audit(tx, { actorId: agentId, action: 'farm.details_opened', entityType: 'farm', entityId: farmId, reason });
    return { name: farmer.name, phone: farmer.phone, pin: (await farmPins(tx, [farmId])).get(farmId) ?? null };
  });
}

export async function verifyFarm(db: Db, agentId: string, farmId: string, { how, noConflict }: VerifyFarm): Promise<void> {
  await db
    .transaction(async (tx) => {
      const { ownerId } = await farmInReach(tx, agentId, farmId);
      if (!(await markVerified(tx, farmId, agentId))) throw new Refusal(409, 'already_decided');
      await audit(tx, { actorId: agentId, action: 'farm.verified', entityType: 'farm', entityId: farmId, details: { how, noConflict } });
      await refreshTrust(tx, ownerId);
    })
    .catch((error: unknown) => {
      if (brokenConstraint(error) === 'farms_verified_by_another') throw new Refusal(403, 'needs_other_person');
      throw error;
    });
}
