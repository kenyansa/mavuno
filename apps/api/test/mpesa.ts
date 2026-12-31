import type { Pool } from 'pg';
import type { Db } from '../src/lib/db.ts';
import { moneyEvents } from '../src/modules/orders/index.ts';
import { moveMoney, NotSent, type Finding, type Moved, type PaymentProvider, type Transfer } from '../src/modules/payments/index.ts';
import { testKeys } from './app.ts';

/** M-Pesa in a test, which can be told to misbehave. */
export class TestMpesa implements PaymentProvider {
  /** Every transfer it accepted, by our reference. */
  readonly taken = new Map<string, Transfer & Moved & { reference: string }>();
  /** How transfers end. "pending" says nothing yet. */
  outcome: 'succeeded' | 'failed' | 'pending' = 'succeeded';
  /**
   * "lost": it does the work, but its answer never arrives. "down": it never gets the message.
   * "busy": it says at once that it will not do it.
   */
  line: 'good' | 'lost' | 'down' | 'busy' = 'good';
  /** Like Daraja: it never tells the receipt, and knows a transfer only by its own reference. */
  likeDaraja = false;
  readonly #db: Db;
  readonly #owner: Pool;
  readonly trouble: string[] = [];

  constructor(db: Db, owner: Pool) {
    this.#db = db;
    this.#owner = owner;
  }

  async send(transfer: Transfer): Promise<string> {
    if (this.line === 'busy') throw new NotSent('Busy');
    if (this.line === 'down') throw new Error('No connection');
    let one = this.taken.get(transfer.ourReference);
    if (!one) {
      one = { ...transfer, reference: crypto.randomUUID(), receipt: `T${crypto.randomUUID().slice(0, 8)}`, at: new Date() };
      this.taken.set(transfer.ourReference, one);
    }
    if (this.line === 'lost') throw new Error('Timed out');
    return one.reference;
  }

  async find({ ourReference, providerReference }: Transfer & { providerReference: string | null }): Promise<Finding> {
    if (this.line !== 'good') throw new Error('Timed out');
    if (this.likeDaraja && !providerReference) return { state: 'pending' };
    const one = this.taken.get(ourReference);
    if (!one) return { state: 'unknown' };
    if (this.outcome !== 'succeeded') return { state: this.outcome };
    return { state: 'succeeded', receipt: this.likeDaraja ? null : one.receipt, amountCents: one.amountCents };
  }

  async moved(from: Date, to: Date): Promise<Moved[]> {
    return this.outcome === 'succeeded' ? [...this.taken.values()].filter(({ at }) => at >= from && at < to) : [];
  }

  /** One round of the worker, as if the waiting time were over. */
  async round(): Promise<number> {
    for (const table of ['payments', 'payouts', 'refunds']) {
      await this.#owner.query(`UPDATE ${table} SET check_at = now() WHERE status IN ('created', 'queued', 'pending') AND check_at < now() + interval '1 day'`);
    }
    return this.work();
  }

  /** One round of the worker, with only what is due now. */
  work(): Promise<number> {
    return moveMoney(this.#db, this, moneyEvents(testKeys), (_kind, _id, error) => this.trouble.push(String(error)));
  }

  /** Until nothing is left to send or to ask about. */
  async settle(): Promise<void> {
    for (let round = 0; round < 20; round += 1) if (!(await this.round())) return;
    throw new Error('Something keeps waiting');
  }

  sentTo(phone: string): number {
    return [...this.taken.values()].filter((one) => one.phone === phone && one.kind !== 'payment').reduce((sum, one) => sum + one.amountCents, 0);
  }
}

/** What is in each account of the ledger. An empty account is left out. */
export async function balances(owner: Pool): Promise<Record<string, number>> {
  const { rows } = await owner.query<{ account: string; cents: string }>(
    'SELECT account, sum(amount_cents) AS cents FROM ledger_lines GROUP BY account HAVING sum(amount_cents) <> 0 ORDER BY account');
  return Object.fromEntries(rows.map((row) => [row.account, Number(row.cents)]));
}
