import { sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';

interface Noticed extends Record<string, unknown> {
  userId: string;
  otherUserId?: string;
  times: number;
}

/** Rule G3: the same two people again and again, who may be making up orders for the ratings. */
export async function repeatedPairs(db: Db, days: number, atLeast: number): Promise<Noticed[]> {
  const { rows } = await db.execute<Noticed>(sql`
    SELECT buyer_id AS "userId", farmer_id AS "otherUserId", count(*)::int AS times
    FROM lots WHERE status = 'completed' AND ended_at > now() - make_interval(days => ${days})
    GROUP BY buyer_id, farmer_id HAVING count(*) >= ${atLeast}`);
  return rows;
}

/** Rule G5: people who often cancel once they have the other side's number, and may be trading outside. */
export async function oftenCancel(db: Db, days: number, atLeast: number): Promise<Noticed[]> {
  // These two states come only after the deposit, which is when numbers are shared.
  const { rows } = await db.execute<Noticed>(sql`
    SELECT CASE status WHEN 'cancelled_by_buyer' THEN buyer_id ELSE farmer_id END AS "userId", count(*)::int AS times
    FROM lots WHERE status IN ('cancelled_by_buyer', 'cancelled_by_farmer') AND ended_at > now() - make_interval(days => ${days})
    GROUP BY 1 HAVING count(*) >= ${atLeast}`);
  return rows;
}
