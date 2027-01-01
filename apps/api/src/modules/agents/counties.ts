import type { Agent, Place } from '@mavuno/shared';
import { eq } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { brokenConstraint, Refusal } from '../../lib/errors.ts';
import { staffWithRole } from '../accounts/index.ts';
import { audit } from '../audit/index.ts';
import { countyNames } from '../places/index.ts';
import { agentCounties } from './tables.ts';

export async function countiesOf(db: Db, agentId: string): Promise<Place[]> {
  const rows = await db.select({ id: agentCounties.countyId }).from(agentCounties).where(eq(agentCounties.userId, agentId));
  return countyNames(db, rows.map((row) => row.id));
}

export async function allAgents(db: Db): Promise<Agent[]> {
  const agents = await staffWithRole(db, 'agent');
  const rows = await db.select().from(agentCounties);
  const names = await countyNames(db, rows.map((row) => row.countyId));
  return agents.map(({ id, name }) => {
    const own = new Set(rows.filter((row) => row.userId === id).map((row) => row.countyId));
    return { id, name, counties: names.filter((county) => own.has(county.id)) };
  });
}

/** Says where an agent works from now on. */
export async function assignCounties(db: Db, adminId: string, agentId: string, countyIds: number[]): Promise<void> {
  if (!(await staffWithRole(db, 'agent')).some((one) => one.id === agentId)) throw new Refusal(404, 'not_found');
  await db
    .transaction(async (tx) => {
      const before = await tx.delete(agentCounties).where(eq(agentCounties.userId, agentId)).returning({ id: agentCounties.countyId });
      if (countyIds.length) await tx.insert(agentCounties).values(countyIds.map((countyId) => ({ userId: agentId, countyId })));
      await audit(tx, {
        actorId: adminId, action: 'agent.counties_assigned', entityType: 'user', entityId: agentId, details: { from: before.map((one) => one.id), to: countyIds },
      });
    })
    .catch((error: unknown) => {
      if (brokenConstraint(error) === 'agent_counties_county_id_fkey') throw new Refusal(400, 'invalid_input', ['countyIds']);
      // Two admins at once: the second one looks at what the first one chose.
      if (brokenConstraint(error) === 'agent_counties_pkey') throw new Refusal(409, 'already_decided');
      throw error;
    });
}
