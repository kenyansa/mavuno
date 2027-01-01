import type { DisputeStatus } from '@mavuno/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { audit } from '../audit/index.ts';
import { disputes, type DisputeRow } from './tables.ts';

type Where = { id: string } | { lotId: string };

export async function lockDispute(tx: Db, where: Where): Promise<DisputeRow> {
  const [dispute] = await tx
    .select()
    .from(disputes)
    .where('id' in where ? eq(disputes.id, where.id) : eq(disputes.lotId, where.lotId))
    .for('update');
  if (!dispute) throw new Refusal(404, 'not_found');
  return dispute;
}

interface Move {
  /** Empty when the system did it. */
  actorId: string | null;
  to: DisputeStatus;
  change?: Omit<Partial<typeof disputes.$inferInsert>, 'status' | 'closedAt'>;
}
/** Moves a dispute from the status it was read in to the next, and writes it down. */
export async function moveDispute(tx: Db, dispute: DisputeRow, { actorId, to, change = {} }: Move): Promise<void> {
  const { rowCount } = await tx
    .update(disputes)
    .set({ ...change, status: to, ...(to === 'closed' ? { closedAt: sql`now()` } : {}) })
    .where(and(eq(disputes.id, dispute.id), eq(disputes.status, dispute.status)));
  if (!rowCount) throw new Refusal(409, 'dispute_changed');
  await audit(tx, {
    actorId, action: 'dispute.status_changed', entityType: 'dispute', entityId: dispute.id, fromStatus: dispute.status, toStatus: to,
  });
}
