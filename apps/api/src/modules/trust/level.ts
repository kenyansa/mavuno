import { eq } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { changeTrust, trustLevels } from '../accounts/index.ts';
import { earnedTrust } from './tables.ts';

/** Gives everyone, or one person, the level they have earned. It goes down too. Safe to repeat. Gives how many changed. */
export async function refreshTrust(db: Db, userId?: string): Promise<number> {
  const earned = await db.select().from(earnedTrust).where(userId ? eq(earnedTrust.userId, userId) : undefined);
  const now = await trustLevels(db, userId);
  let changed = 0;
  for (const one of earned) {
    const from = now.get(one.userId);
    if (!from || from === one.level) continue;
    changed += await db.transaction((tx) => changeTrust(tx, one.userId, from, one.level));
  }
  return changed;
}
