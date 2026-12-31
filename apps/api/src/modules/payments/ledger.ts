import { sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';

type Account = 'mpesa' | 'deposits_held' | 'owed_to_farmers' | 'owed_to_buyers' | 'fee_income' | 'mpesa_charges';
export interface Line {
  account: Account;
  /** Plus is into the account, minus is out of it. */
  amountCents: number;
  lotId?: string;
}
interface Entry {
  /** Names what happened. The database refuses the same event a second time. */
  eventKey: string;
  description: string;
  cause: { paymentId: string } | { payoutId: string } | { refundId: string } | null;
  lines: Line[];
}

/** Adds one event to the ledger, in the transaction of the change that it is about. Its lines must add up to zero. */
export async function record(tx: Db, { eventKey, description, cause, lines }: Entry): Promise<void> {
  const ids = { paymentId: null, payoutId: null, refundId: null, ...cause };
  const moved = lines.filter((line) => line.amountCents !== 0);
  const { rows } = await tx.execute<{ id: string }>(sql`
    INSERT INTO ledger_entries (event_key, description, payment_id, payout_id, refund_id)
    VALUES (${eventKey}, ${description}, ${ids.paymentId}, ${ids.payoutId}, ${ids.refundId}) RETURNING id`);
  const values = moved.map(
    ({ account, amountCents, lotId }, index) => sql`(${rows[0]?.id}, ${index + 1}, ${account}, ${amountCents}, ${lotId ?? null})`,
  );
  await tx.execute(sql`
    INSERT INTO ledger_lines (entry_id, line_no, account, amount_cents, lot_id) VALUES ${sql.join(values, sql`, `)}`);
}
