import type { PersonDetails, Role, Standing } from '@mavuno/shared';
import { and, eq, inArray, lte, sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { audit } from '../audit/index.ts';
import { userRoles, users } from './tables.ts';

/** Refuses someone who may not begin anything new: no listings, requests, offers or orders. */
export async function mayBegin(tx: Db, userId: string): Promise<void> {
  const [user] = await tx.select({ status: users.status, until: users.statusUntil }).from(users).where(eq(users.id, userId));
  if (!user) throw new Refusal(404, 'not_found');
  const isOver = user.until !== null && user.until <= new Date();
  if (user.status === 'active' || isOver) return;
  throw new Refusal(403, user.status === 'limited' ? 'account_limited' : 'account_blocked');
}

export interface TraderRow {
  id: string;
  status: Standing;
  until: Date | null;
  trustLevel: 'new' | 'verified' | 'trusted';
  roles: Role[];
}
/** Someone who buys or sells. Staff have rules of their own, and a deleted account has nobody in it. */
export async function findTrader(db: Db, id: string, lock = false): Promise<TraderRow> {
  const query = db
    .select({ id: users.id, status: users.status, until: users.statusUntil, trustLevel: users.trustLevel })
    .from(users)
    .where(eq(users.id, id));
  const [user] = lock ? await query.for('update') : await query;
  const roles = (await db.select({ role: userRoles.role }).from(userRoles).where(eq(userRoles.userId, id))).map((one) => one.role);
  if (!user || user.status === 'deleted' || !roles.some((role) => role === 'farmer' || role === 'buyer')) throw new Refusal(404, 'not_found');
  return { ...user, status: user.status, roles };
}

/** Limits, suspends, bans or frees an account. Who decides that, and why, is the business of the trust module. */
export async function setStanding(tx: Db, actorId: string | null, user: TraderRow, to: Standing, until: Date | null): Promise<void> {
  if (user.status === to && user.until?.getTime() === until?.getTime()) return;
  const { rowCount } = await tx.update(users).set({ status: to, statusUntil: until }).where(and(eq(users.id, user.id), eq(users.status, user.status)));
  if (!rowCount) throw new Refusal(409, 'already_decided');
  await audit(tx, { actorId, action: 'user.status_changed', entityType: 'user', entityId: user.id, fromStatus: user.status, toStatus: to });
}

/** Accounts whose limit or suspension is over. */
export async function endedLimits(db: Db): Promise<string[]> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(and(inArray(users.status, ['limited', 'suspended']), lte(users.statusUntil, sql`now()`)));
  return rows.map((row) => row.id);
}

/** Who someone is, for a member of staff who said why they need it (rule S5). Each look is written down. */
export async function openDetails(db: Db, staffId: string, id: string, reason: string): Promise<PersonDetails> {
  return db.transaction(async (tx) => {
    await findTrader(tx, id);
    const [user] = await tx.select({ name: users.name, businessName: users.businessName, phone: users.phone }).from(users).where(eq(users.id, id));
    if (!user) throw new Refusal(404, 'not_found');
    await audit(tx, { actorId: staffId, action: 'user.details_opened', entityType: 'user', entityId: id, reason });
    return user;
  });
}

/** Rule G1: accounts that are paid on the number of another one. */
export async function samePayoutPhones(db: Db): Promise<{ userId: string; otherUserId: string; times: number }[]> {
  const { rows } = await db.execute<{ userId: string; otherUserId: string; times: number }>(sql`
    SELECT one.id AS "userId", other.id AS "otherUserId", 1 AS times
    FROM users one
    JOIN users other ON other.id <> one.id AND (other.phone = one.payout_phone OR (other.payout_phone = one.payout_phone AND other.id < one.id))`);
  return rows;
}
