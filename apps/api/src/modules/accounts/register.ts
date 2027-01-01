import { RULES_VERSION, type RegisterFarmer, type Registration } from '@mavuno/shared';
import { sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { brokenConstraint, Refusal } from '../../lib/errors.ts';
import { audit } from '../audit/index.ts';
import { startSession, type NewSession } from './sessions.ts';
import { userRoles } from './tables.ts';

/** Creates the account of someone who has proven their phone number. */
export async function addTrader(db: Db, phone: string, input: Registration): Promise<string> {
  try {
    return await db.transaction(async (tx) => {
      const { rows } = await tx.execute<{ id: string }>(sql`
        INSERT INTO users (name, business_name, phone, phone_verified_at, email, ward_id, language, notes,
                           rules_version, rules_accepted_at)
        VALUES (${input.name}, ${input.businessName}, ${phone}, now(), ${input.email}, ${input.wardId},
                ${input.language}, ${input.notes}, ${input.rulesVersion}, now())
        RETURNING id`);
      const id = rows[0]?.id ?? '';
      await tx.insert(userRoles).values(input.roles.map((role) => ({ userId: id, role })));
      await audit(tx, {
        actorId: id,
        action: 'user.registered',
        entityType: 'user',
        entityId: id,
        toStatus: 'active',
        details: { roles: input.roles, rulesVersion: input.rulesVersion },
      });
      return id;
    });
  } catch (error) {
    const constraint = brokenConstraint(error);
    if (constraint === 'users_phone_key') throw new Refusal(409, 'phone_taken');
    if (constraint === 'users_email_key') throw new Refusal(409, 'email_taken');
    if (constraint === 'users_ward_id_fkey') throw new Refusal(400, 'invalid_input', ['wardId']);
    throw error;
  }
}

/** Creates the account and signs it in. */
export const register = (db: Db, phone: string, input: Registration): Promise<NewSession> =>
  db.transaction(async (tx) => startSession(tx, await addTrader(tx, phone, input), 'trader'));

/** An account that an agent makes for a farmer. The number still has to be proven by whoever holds the phone. */
export async function addFarmer(tx: Db, agentId: string, farmer: Pick<RegisterFarmer, 'name' | 'phone' | 'wardId' | 'language'>): Promise<string> {
  try {
    const { rows } = await tx.execute<{ id: string }>(sql`
      INSERT INTO users (name, phone, ward_id, language, registered_by, rules_version, rules_accepted_at)
      VALUES (${farmer.name}, ${farmer.phone}, ${farmer.wardId}, ${farmer.language}, ${agentId}, ${RULES_VERSION}, now())
      RETURNING id`);
    const id = rows[0]?.id ?? '';
    await tx.insert(userRoles).values({ userId: id, role: 'farmer' });
    await audit(tx, {
      actorId: agentId, action: 'user.registered_by_agent', entityType: 'user', entityId: id, toStatus: 'active', details: { rulesVersion: RULES_VERSION },
    });
    return id;
  } catch (error) {
    if (brokenConstraint(error) === 'users_phone_key') throw new Refusal(409, 'phone_taken', ['phone']);
    throw error;
  }
}

/** Everyone whom this agent signed up. */
export async function registeredBy(db: Db, agentId: string): Promise<string[]> {
  const { rows } = await db.execute<{ id: string }>(sql`SELECT id FROM users WHERE registered_by = ${agentId}`);
  return rows.map((row) => row.id);
}

/** Whoever holds the phone has just used it: with a code from an SMS, or by dialling our number. */
export async function provePhone(tx: Db, userId: string): Promise<void> {
  await tx.execute(sql`UPDATE users SET phone_verified_at = now() WHERE id = ${userId} AND phone_verified_at IS NULL`);
}
