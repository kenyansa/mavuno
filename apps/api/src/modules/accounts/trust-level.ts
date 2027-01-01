import { and, eq } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { audit } from '../audit/index.ts';
import type { TrustLevel } from './contact.ts';
import { users } from './tables.ts';

export async function trustLevels(db: Db, userId?: string): Promise<Map<string, TrustLevel>> {
  const rows = await db.select({ id: users.id, level: users.trustLevel }).from(users).where(userId ? eq(users.id, userId) : undefined);
  return new Map(rows.map((row) => [row.id, row.level]));
}

/** Gives someone another level. What earns it is the business of the trust module. */
export async function changeTrust(tx: Db, userId: string, from: TrustLevel, to: TrustLevel): Promise<number> {
  const { rowCount } = await tx.update(users).set({ trustLevel: to }).where(and(eq(users.id, userId), eq(users.trustLevel, from)));
  if (!rowCount) return 0;
  await audit(tx, { actorId: null, action: 'user.trust_changed', entityType: 'user', entityId: userId, fromStatus: from, toStatus: to });
  return 1;
}
