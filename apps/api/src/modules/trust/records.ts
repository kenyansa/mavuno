import type { TrustRecord } from '@mavuno/shared';
import { inArray } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { userRecords } from './tables.ts';

/** How these people have kept to what they agreed. */
export async function recordsOf(db: Db, userIds: string[]): Promise<Map<string, TrustRecord>> {
  const rows = await db.select().from(userRecords).where(inArray(userRecords.userId, [...new Set(userIds)]));
  return new Map(rows.map(({ userId, kept, broken, ratings, average }) => [userId, { kept, broken, ratings, average }]));
}
