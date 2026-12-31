import type { Registration } from '@mavuno/shared';
import { sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { brokenConstraint, Refusal } from '../../lib/errors.ts';
import { audit } from '../audit/index.ts';
import { startSession, type NewSession } from './sessions.ts';
import { userRoles } from './tables.ts';

/** Creates the account and signs it in. The phone number must have been verified. */
export async function register(db: Db, phone: string, input: Registration): Promise<NewSession> {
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
      return startSession(tx, id, 'trader');
    });
  } catch (error) {
    const constraint = brokenConstraint(error);
    if (constraint === 'users_phone_key') throw new Refusal(409, 'phone_taken');
    if (constraint === 'users_email_key') throw new Refusal(409, 'email_taken');
    if (constraint === 'users_ward_id_fkey') throw new Refusal(400, 'invalid_input', ['wardId']);
    throw error;
  }
}
