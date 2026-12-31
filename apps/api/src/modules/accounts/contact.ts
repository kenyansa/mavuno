import type { Language } from '@mavuno/shared';
import { eq, sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { users } from './tables.ts';

/** Where to send someone an SMS, and in which language. Null once they have deleted their account. */
export async function contactOf(tx: Db, userId: string): Promise<{ phone: string; language: Language } | null> {
  const [user] = await tx.select({ phone: users.phone, language: users.language }).from(users).where(eq(users.id, userId));
  return user?.phone ? { phone: user.phone, language: user.language } : null;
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
