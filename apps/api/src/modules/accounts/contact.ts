import type { Language } from '@mavuno/shared';
import { eq } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { users } from './tables.ts';

/** Where to send someone an SMS, and in which language. Null once they have deleted their account. */
export async function contactOf(tx: Db, userId: string): Promise<{ phone: string; language: Language } | null> {
  const [user] = await tx.select({ phone: users.phone, language: users.language }).from(users).where(eq(users.id, userId));
  return user?.phone ? { phone: user.phone, language: user.language } : null;
}
