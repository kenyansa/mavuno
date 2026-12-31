import type { Language } from '@mavuno/shared';
import { eq, inArray, sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { users } from './tables.ts';

/** Where to send someone an SMS, and in which language. Null once they have deleted their account. */
export async function contactOf(tx: Db, userId: string): Promise<{ phone: string; language: Language } | null> {
  const [user] = await tx.select({ phone: users.phone, language: users.language }).from(users).where(eq(users.id, userId));
  return user?.phone ? { phone: user.phone, language: user.language } : null;
}

/** Where a farmer's money goes, and until when it waits after a change of number (rule against SIM swaps). */
export async function receiverOf(tx: Db, farmerId: string): Promise<{ farmerId: string; phone: string; pausedUntil: Date | null }> {
  const { rows } = await tx.execute<{ phone: string | null; paused: string | null }>(sql`
    SELECT coalesce(payout_phone, phone) AS phone, extract(epoch FROM payouts_paused_until) * 1000 AS paused FROM users WHERE id = ${farmerId}`);
  const [user] = rows;
  if (!user?.phone) throw new Error('A farmer without a number to pay');
  return { farmerId, phone: user.phone, pausedUntil: user.paused === null ? null : new Date(Number(user.paused)) };
}

export interface Person {
  name: string;
  businessName: string | null;
  phone: string | null;
}
/** Who people are. Only for those who may know: see where it is called. */
export async function peopleIn(db: Db, ids: string[]): Promise<Map<string, Person>> {
  const rows = await db
    .select({ id: users.id, name: users.name, businessName: users.businessName, phone: users.phone })
    .from(users)
    .where(inArray(users.id, ids));
  return new Map(rows.map(({ id, ...person }) => [id, person]));
}

export type TrustLevel = 'new' | 'verified' | 'trusted';
export async function trustOf(db: Db, userId: string): Promise<TrustLevel> {
  const [user] = await db.select({ level: users.trustLevel }).from(users).where(eq(users.id, userId));
  return user?.level ?? 'new';
}

/** Rule G3: whether one of these people is paid on this person's number, or the other way round. */
export async function sharesPhone(db: Db, userId: string, others: string[]): Promise<boolean> {
  const { rows } = await db.execute(sql`
    SELECT 1 FROM users me JOIN users other ON other.id = ANY(${sql.param(others)}::uuid[]) AND other.id <> me.id
    WHERE me.id = ${userId}
      AND (other.payout_phone IN (me.phone, me.payout_phone) OR me.payout_phone = other.phone)
    LIMIT 1`);
  return rows.length > 0;
}
