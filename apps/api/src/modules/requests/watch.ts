import { sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';

/** Rule B5: buyers who got offers for many requests and took none, and may only want to learn prices. */
export async function neverAccept(db: Db, days: number, atLeast: number): Promise<{ userId: string; times: number }[]> {
  const { rows } = await db.execute<{ userId: string; times: number }>(sql`
    SELECT buyer_id AS "userId", count(*)::int AS times
    FROM requests
    WHERE status <> 'open' AND created_at > now() - make_interval(days => ${days})
      AND EXISTS (SELECT FROM offers WHERE request_id = requests.id)
    GROUP BY buyer_id
    HAVING count(*) >= ${atLeast} AND count(*) FILTER (WHERE status = 'fulfilled') = 0`);
  return rows;
}
