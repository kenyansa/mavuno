import { addDays, type MpesaDifference } from '@mavuno/shared';
import { sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import type { PaymentProvider } from './provider.ts';

interface Ours extends Record<string, unknown> {
  reference: string;
  receipt: string | null;
  cents: number;
  /** What the ledger says that moved. */
  recorded: number;
  on_day: boolean;
}

/**
 * Compares one day's movements in our ledger with those at M-Pesa, both ways, and keeps what does not
 * agree. The two clocks differ, so whatever one side has on that day may be on the day before or after
 * at the other. Safe to repeat. Gives null if there is nothing to compare with.
 */
export async function compareWithMpesa(db: Db, provider: PaymentProvider, day: string): Promise<MpesaDifference[] | null> {
  const start = (which: string) => new Date(`${which}T00:00:00+03:00`);
  const theirs = await provider.moved(start(addDays(day, -1)), start(addDays(day, 2)));
  if (!theirs) return null;
  const isOnDay = (at: Date) => at >= start(day) && at < start(addDays(day, 1));

  const { rows: ours } = await db.execute<Ours>(sql`
    SELECT moved.our_reference AS reference, moved.mpesa_receipt AS receipt, moved.amount_cents::float8 AS cents,
           abs(sum(lines.amount_cents))::float8 AS recorded,
           min(entries.created_at) >= ${start(day)} AND min(entries.created_at) < ${start(addDays(day, 1))} AS on_day
    FROM ledger_lines AS lines
    JOIN ledger_entries AS entries ON entries.id = lines.entry_id
    JOIN (
      SELECT id, our_reference, mpesa_receipt, amount_cents FROM payments
      UNION ALL SELECT id, our_reference, mpesa_receipt, amount_cents FROM payouts
      UNION ALL SELECT id, our_reference, mpesa_receipt, amount_cents FROM refunds
    ) AS moved ON moved.id = coalesce(entries.payment_id, entries.payout_id, entries.refund_id)
    WHERE lines.account = 'mpesa' AND entries.created_at >= ${start(addDays(day, -2))}
    GROUP BY moved.our_reference, moved.mpesa_receipt, moved.amount_cents`);

  const recorded = new Map(ours.map((one) => [one.reference, one]));
  const seen = new Set(theirs.map((one) => one.ourReference));
  const theirsOnDay = theirs.filter((one) => isOnDay(one.at));
  const oursOnDay = ours.filter((one) => one.on_day);
  const differences: MpesaDifference[] = [];
  for (const { ourReference: reference, receipt, amountCents } of theirsOnDay) {
    const own = recorded.get(reference);
    if (!own) differences.push({ reference, problem: 'not_recorded' });
    else if (own.receipt !== receipt || own.cents !== amountCents || own.recorded !== amountCents) differences.push({ reference, problem: 'not_the_same' });
  }
  for (const { reference } of oursOnDay) if (!seen.has(reference)) differences.push({ reference, problem: 'not_at_mpesa' });

  const compared = new Set([...theirsOnDay.map((one) => one.ourReference), ...oursOnDay.map((one) => one.reference)]).size;
  await db.execute(sql`
    INSERT INTO mpesa_checks (day, compared, differences) VALUES (${day}, ${compared}, ${JSON.stringify(differences)})
    ON CONFLICT (day) DO UPDATE SET compared = excluded.compared, differences = excluded.differences, checked_at = now()`);
  return differences;
}
