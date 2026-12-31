import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { audit } from '../audit/index.ts';
import { record } from './ledger.ts';
import { NotSent, type Finding, type PaymentProvider, type Transfer } from './provider.ts';
import { payments, payouts, refunds, type PaymentRow, type PayoutRow, type RefundRow } from './tables.ts';

/** What happens next is for others to decide. Each runs in the transaction that saves the news. */
export interface MoneyEvents {
  paid: (tx: Db, payment: PaymentRow) => Promise<void>;
  paidOut: (tx: Db, payout: PayoutRow) => Promise<void>;
  refunded: (tx: Db, refund: RefundRow & { orderId: string }) => Promise<void>;
}
type Job =
  | { kind: 'payment'; row: PaymentRow }
  | { kind: 'payout'; row: PayoutRow }
  | { kind: 'refund'; row: RefundRow };

const TABLES = { payment: payments, payout: payouts, refund: refunds } as const;
/** M-Pesa gets this long to answer. Nobody else takes the job before that. */
const ANSWER_SECONDS = 20;
/** A prompt that M-Pesa never got is not sent any more after this: the buyer has put the phone away. */
const PROMPT_MINUTES = 10;

/** Takes what is due, a few of each kind. Several workers may run this at once. */
async function take(db: Db): Promise<Job[]> {
  const due = (table: string) => sql`id IN (
    SELECT id FROM ${sql.identifier(table)}
    WHERE status IN ('created', 'queued', 'pending') AND check_at <= now()
    ORDER BY check_at LIMIT 10
    FOR UPDATE SKIP LOCKED)`;
  // Longer after each look: 4 seconds, 8, 16, and at most 10 minutes.
  const next = {
    checks: sql`checks + 1`,
    checkAt: sql`now() + make_interval(secs => ${ANSWER_SECONDS} + least(600, 4 * power(2, least(checks, 10))))`,
    status: 'pending' as const,
  };
  return db.transaction(async (tx) => {
    const jobs: Job[] = [];
    for (const row of await tx.update(payments).set(next).where(due('payments')).returning()) jobs.push({ kind: 'payment', row });
    for (const row of await tx.update(payouts).set(next).where(due('payouts')).returning()) jobs.push({ kind: 'payout', row });
    for (const row of await tx.update(refunds).set(next).where(due('refunds')).returning()) jobs.push({ kind: 'refund', row });
    for (const { kind, row } of jobs.filter((job) => job.row.checks === 1)) {
      await audit(tx, {
        actorId: null, action: `${kind}.status_changed`, entityType: kind, entityId: row.id,
        fromStatus: kind === 'payment' ? 'created' : 'queued', toStatus: 'pending',
      });
    }
    return jobs;
  });
}

async function inTime<Result>(answer: Promise<Result>): Promise<Result> {
  const { promise: late, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => reject(new Error('M-Pesa did not answer in time')), (ANSWER_SECONDS - 2) * 1000);
  try {
    return await Promise.race([answer, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sends what is new, and asks about what was sent before. An error or a silence is never taken for a
 * failure: the row stays "pending", and M-Pesa is asked again later. Gives how many it looked at.
 */
export async function moveMoney(
  db: Db,
  provider: PaymentProvider,
  events: MoneyEvents,
  onTrouble: (kind: string, id: string, error: unknown) => void,
): Promise<number> {
  const jobs = await take(db);
  await Promise.all(
    jobs.map(async (job) => {
      try {
        await step(db, provider, events, job);
      } catch (error) {
        onTrouble(job.kind, job.row.id, error);
      }
    }),
  );
  return jobs.length;
}

async function step(db: Db, provider: PaymentProvider, events: MoneyEvents, job: Job): Promise<void> {
  const { row, kind } = job;
  const transfer: Transfer = { kind, ourReference: row.ourReference, phone: row.phone, amountCents: row.amountCents };
  const isOld = row.createdAt.getTime() < Date.now() - PROMPT_MINUTES * 60_000;
  const send = async () => {
    const providerReference = await inTime(provider.send(transfer)).catch(async (error: unknown) => {
      if (error instanceof NotSent) await (kind === 'payment' && isOld ? finish(db, events, job, { state: 'failed' }) : putBack(db, job));
      throw error;
    });
    const table = TABLES[kind];
    await db
      .update(table)
      .set({ providerReference, checkAt: sql`now() + interval '4 seconds'` })
      .where(and(eq(table.id, row.id), eq(table.status, 'pending')));
  };
  if (row.checks === 1) return send();

  const found = await inTime(provider.find({ ...transfer, providerReference: row.providerReference }));
  switch (found.state) {
    case 'pending':
      // A buyer is typing a PIN and looking at the page.
      if (kind === 'payment' && !isOld) await db.update(payments).set({ checkAt: sql`now() + interval '5 seconds'` }).where(and(eq(payments.id, row.id), eq(payments.status, 'pending')));
      return;
    case 'unknown':
      return kind === 'payment' && isOld ? finish(db, events, job, { state: 'failed' }) : send();
    case 'failed':
      return finish(db, events, job, found);
    case 'succeeded':
      // Nobody can say what this means for the order, so a person has to look.
      if (found.amountCents !== row.amountCents) throw new Error('M-Pesa moved another amount than we asked for');
      return finish(db, events, job, found);
  }
}

/** Nothing was sent, so it waits to be sent as if for the first time. */
async function putBack(db: Db, { kind, row }: Job): Promise<void> {
  const table = TABLES[kind];
  const to = kind === 'payment' ? 'created' : 'queued';
  await db.transaction(async (tx) => {
    const { rowCount } = await tx
      .update(table)
      .set({ status: to, checks: 0, checkAt: sql`now() + interval '30 seconds'` })
      .where(and(eq(table.id, row.id), eq(table.status, 'pending')));
    if (!rowCount) return;
    await audit(tx, { actorId: null, action: `${kind}.status_changed`, entityType: kind, entityId: row.id, fromStatus: 'pending', toStatus: to });
  });
}

/** Saves the end of a transfer, with everything that follows from it. Only the first to get here does anything. */
async function finish(db: Db, events: MoneyEvents, { kind, row }: Job, end: Extract<Finding, { state: 'succeeded' | 'failed' }>): Promise<void> {
  const table = TABLES[kind];
  await db.transaction(async (tx) => {
    const { rowCount } = await tx
      .update(table)
      .set({ status: end.state, mpesaReceipt: end.state === 'failed' ? null : (end.receipt ?? sql`${table.mpesaReceipt}`) })
      .where(and(eq(table.id, row.id), eq(table.status, 'pending')));
    if (!rowCount) return;
    await audit(tx, {
      actorId: null, action: `${kind}.status_changed`, entityType: kind, entityId: row.id, fromStatus: 'pending', toStatus: end.state,
    });
    if (end.state === 'failed') return;
    if (kind === 'payment') return events.paid(tx, row);
    const isPayout = kind === 'payout';
    await record(tx, {
      eventKey: `${kind}:${row.id}:succeeded`,
      description: isPayout ? 'Deposit sent to the farmer' : 'Money sent back to the buyer',
      cause: isPayout ? { payoutId: row.id } : { refundId: row.id },
      lines: [
        { account: isPayout ? 'owed_to_farmers' : 'owed_to_buyers', amountCents: row.amountCents, ...(row.lotId ? { lotId: row.lotId } : {}) },
        { account: 'mpesa', amountCents: -row.amountCents },
      ],
    });
    if (isPayout) return events.paidOut(tx, row);
    const [payment] = await tx.select({ orderId: payments.orderId }).from(payments).where(eq(payments.id, row.paymentId));
    return events.refunded(tx, { ...row, orderId: payment?.orderId ?? '' });
  });
}
