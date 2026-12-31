import type { MoneyAttention, Payout } from '@mavuno/shared';
import { desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { payouts } from './tables.ts';

/** Longer than any healthy transfer takes. */
const SLOW_MINUTES = 60;
const moment = sql`to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

/** What staff should look at. References and amounts only: phone numbers are not needed for it. */
export async function moneyAttention(db: Db): Promise<Omit<MoneyAttention, 'lockedLots'>> {
  const { rows: failed } = await db.execute<MoneyAttention['failed'][number] & Record<string, unknown>>(sql`
    SELECT 'payout' AS kind, id, our_reference AS reference, amount_cents::float8 AS "amountCents",
           ${moment} AS "createdAt"
    FROM payouts AS failed
    WHERE status = 'failed' AND NOT EXISTS (SELECT 1 FROM payouts WHERE lot_id = failed.lot_id AND id > failed.id)
    UNION ALL
    SELECT 'refund', id, our_reference, amount_cents::float8, ${moment}
    FROM refunds AS failed
    WHERE status = 'failed' AND NOT EXISTS (SELECT 1 FROM refunds WHERE retry_of = failed.id)
    ORDER BY 5`);
  const { rows: slow } = await db.execute<MoneyAttention['slow'][number] & Record<string, unknown>>(sql`
    SELECT * FROM (
      SELECT 'payment' AS kind, our_reference AS reference, amount_cents::float8 AS "amountCents", created_at FROM payments WHERE status IN ('created', 'pending')
      UNION ALL SELECT 'payout', our_reference, amount_cents::float8, created_at FROM payouts WHERE status = 'pending' OR (status = 'queued' AND check_at < now() + interval '2 minutes')
      UNION ALL SELECT 'refund', our_reference, amount_cents::float8, created_at FROM refunds WHERE status IN ('queued', 'pending')
    ) AS waiting
    WHERE created_at < now() - make_interval(mins => ${SLOW_MINUTES}) ORDER BY created_at LIMIT 100`);
  const { rows: checks } = await db.execute<MoneyAttention['checks'][number] & Record<string, unknown>>(sql`
    SELECT day::text, compared, differences FROM mpesa_checks ORDER BY day DESC LIMIT 14`);
  const { rows: accounts } = await db.execute<MoneyAttention['accounts'][number] & Record<string, unknown>>(sql`
    SELECT account, sum(amount_cents)::float8 AS cents FROM ledger_lines GROUP BY account ORDER BY account`);
  return {
    failed,
    slow: slow.map(({ kind, reference, amountCents }) => ({ kind, reference, amountCents })),
    checks,
    accounts,
  };
}

/** What a farmer has been paid, or will be. The newest first. */
export async function payoutsOf(db: Db, farmerId: string): Promise<(Omit<Payout, 'reference'> & { lotId: string })[]> {
  // A failed try is not news for the farmer: the money is still on its way.
  const rows = await db
    .selectDistinctOn([payouts.lotId], {
      id: payouts.id, lotId: payouts.lotId, amountCents: payouts.amountCents, status: payouts.status, createdAt: payouts.createdAt,
    })
    .from(payouts)
    .where(eq(payouts.farmerId, farmerId))
    .orderBy(payouts.lotId, desc(payouts.id));
  return rows
    .toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, 200)
    .map(({ status, createdAt, ...row }) => ({ ...row, arrived: status === 'succeeded', createdAt: createdAt.toISOString() }));
}
