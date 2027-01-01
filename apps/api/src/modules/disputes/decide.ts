import { brokenBy, shareOut, type DecideDispute, type DisputedLot } from '@mavuno/shared';
import { and, desc, eq, isNull, lte, sql } from 'drizzle-orm';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { brokenConstraint, Refusal } from '../../lib/errors.ts';
import { tell } from '../accounts/index.ts';
import { readSettings } from '../admin/index.ts';
import { audit } from '../audit/index.ts';
import { askAboutPickups, lotsInWords, settleLot, silentLots } from '../orders/index.ts';
import { lockDispute, moveDispute } from './change.ts';
import { decisionDue, hasAccepted, isLate, lockOwn, openForSilence } from './report.ts';
import { appeals, decisions, disputes, type DecisionRow, type DisputeRow } from './tables.ts';

const SAME_PERSON = new Set(['dispute_decisions_other_person', 'dispute_decisions_two_people']);
/** The database knows who may not decide. This puts it into words. */
const refuseSamePerson = (error: unknown): never => {
  if (SAME_PERSON.has(brokenConstraint(error) ?? '')) throw new Refusal(403, 'needs_other_person');
  throw error;
};

/** The first decision, or the one after an appeal. */
async function roundOf(tx: Db, disputeId: string): Promise<1 | 2> {
  return (await tx.$count(appeals, eq(appeals.disputeId, disputeId))) ? 2 : 1;
}

/** Support decides who gets the money. A large refund waits for a second person (rule S4). */
export async function decideDispute(db: Db, keys: Keys, staffId: string, id: string, { outcome, farmerShareCents, reason }: DecideDispute): Promise<void> {
  await db
    .transaction(async (tx) => {
      const dispute = await lockDispute(tx, { id });
      if (dispute.status !== 'waiting_for_decision' && dispute.status !== 'appealed') throw new Refusal(409, 'dispute_changed');
      const lot = await lotOf(tx, dispute);
      const share = outcome === 'completed' ? lot.depositCents : outcome === 'refunded' ? 0 : (farmerShareCents ?? 0);
      if (outcome === 'split' && (share <= 0 || share >= lot.depositCents)) throw new Refusal(400, 'invalid_input', ['farmerShareCents']);
      const { large_refund_cents: large } = await readSettings(tx, 'large_refund_cents');
      const needsCheck = shareOut(lot, share).buyerCents > large;
      const round = await roundOf(tx, id);
      const [decision] = await tx
        .insert(decisions)
        .values({ disputeId: id, round, outcome, farmerShareCents: share, reason, decidedBy: staffId, needsCheck })
        .returning();
      if (!decision) throw new Error('The decision was not saved');
      await audit(tx, { actorId: staffId, action: 'dispute.decided', entityType: 'dispute', entityId: id, details: { round, outcome, farmerShareCents: share } });
      if (needsCheck) return moveDispute(tx, dispute, { actorId: staffId, to: 'waiting_for_second' });
      return takeEffect(tx, keys, staffId, dispute, decision, lot);
    })
    .catch(refuseSamePerson);
}

/** The second person agrees, or sends it back to be decided again. */
export async function checkDecision(db: Db, keys: Keys, staffId: string, id: string, approve: boolean): Promise<void> {
  await db
    .transaction(async (tx) => {
      const dispute = await lockDispute(tx, { id });
      if (dispute.status !== 'waiting_for_second') throw new Refusal(409, 'dispute_changed');
      const [decision] = await tx
        .update(decisions)
        .set({ checkedBy: staffId, checkResult: approve ? 'approved' : 'sent_back' })
        .where(and(eq(decisions.disputeId, id), isNull(decisions.checkResult), eq(decisions.needsCheck, true)))
        .returning();
      if (!decision) throw new Error('No decision to check');
      await audit(tx, { actorId: staffId, action: 'dispute.checked', entityType: 'dispute', entityId: id, details: { approve } });
      if (approve) return takeEffect(tx, keys, staffId, dispute, decision, await lotOf(tx, dispute));
      return moveDispute(tx, dispute, { actorId: staffId, to: decision.round === 1 ? 'waiting_for_decision' : 'appealed' });
    })
    .catch(refuseSamePerson);
}

async function lotOf(tx: Db, { lotId }: DisputeRow): Promise<DisputedLot> {
  const lot = (await lotsInWords(tx, [lotId])).get(lotId);
  if (!lot) throw new Error('A dispute without its lot');
  return lot;
}

/**
 * Tells both sides. Money that has gone to a phone cannot be called back, so after the first decision it
 * waits until nobody can appeal any more.
 */
async function takeEffect(tx: Db, keys: Keys, staffId: string, dispute: DisputeRow, decision: DecisionRow, lot: DisputedLot): Promise<void> {
  const isFinal = decision.round === 2;
  const { appeal_days: days } = await readSettings(tx, 'appeal_days');
  const appealUntil = isFinal ? null : new Date(Date.now() + days * 24 * 3_600_000);
  if (isFinal) await close(tx, staffId, dispute, decision);
  else await moveDispute(tx, dispute, { actorId: staffId, to: 'decided', change: { appealUntil } });
  const { farmerCents, buyerCents } = shareOut(lot, decision.farmerShareCents);
  for (const userId of [dispute.buyerId, dispute.farmerId]) {
    await tell(tx, keys, userId, 'dispute_decided', `${decision.id}:${userId}`, {
      reference: lot.reference, farmerCents, buyerCents, appealUntil: appealUntil?.toISOString() ?? null,
    }, null);
  }
}

async function close(tx: Db, actorId: string | null, dispute: DisputeRow, decision: DecisionRow): Promise<void> {
  await moveDispute(tx, dispute, { actorId, to: 'closed' });
  await settleLot(tx, dispute.lotId, { ...decision, brokenBy: brokenBy(dispute.kind, decision.outcome) });
}

/** The decision that counts: the newest that was not sent back. */
async function decisionOf(tx: Db, disputeId: string): Promise<DecisionRow> {
  const [decision] = await tx
    .select()
    .from(decisions)
    .where(and(eq(decisions.disputeId, disputeId), sql`${decisions.checkResult} IS DISTINCT FROM 'sent_back'`))
    .orderBy(desc(decisions.round))
    .limit(1);
  if (!decision) throw new Error('Decided, but without a decision');
  return decision;
}

/** One side is content. Once both are, the money does not have to wait. */
export async function acceptDecision(db: Db, userId: string, lotId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const dispute = await lockOwn(tx, userId, lotId);
    if (dispute.status !== 'decided' || hasAccepted(dispute, userId)) throw new Refusal(409, 'dispute_changed');
    const isBuyer = userId === dispute.buyerId;
    await tx.update(disputes).set(isBuyer ? { buyerAcceptedAt: sql`now()` } : { farmerAcceptedAt: sql`now()` }).where(eq(disputes.id, dispute.id));
    await audit(tx, { actorId: userId, action: 'dispute.accepted', entityType: 'dispute', entityId: dispute.id });
    if (hasAccepted(dispute, isBuyer ? dispute.farmerId : dispute.buyerId)) await close(tx, userId, dispute, await decisionOf(tx, dispute.id));
  });
}

/** Everything that happens because time has passed. Safe to repeat, and to run twice at once. */
export async function advanceDisputes(db: Db, keys: Keys): Promise<number> {
  const { report_hours_after: askAfter, pickup_answer_hours: silence } = await readSettings(db, 'report_hours_after', 'pickup_answer_hours');
  let moved = await askAboutPickups(db, keys, askAfter);

  /** Each in its own transaction, so that one problem does not stop the rest. Someone may have been faster. */
  const each = async (ids: string[], work: (id: string) => Promise<void>) => {
    for (const id of ids) {
      await work(id).then(
        () => (moved += 1),
        (error: unknown) => {
          if (!(error instanceof Refusal)) throw error;
        },
      );
    }
  };
  await each(await silentLots(db, silence), (lotId) => openForSilence(db, keys, lotId));

  const unanswered = await db.select({ id: disputes.id }).from(disputes).where(isLate());
  await each(unanswered.map((one) => one.id), (id) =>
    db.transaction(async (tx) => {
      const dispute = await lockDispute(tx, { id });
      if (dispute.status === 'waiting_for_answer') {
        await moveDispute(tx, dispute, { actorId: null, to: 'waiting_for_decision', change: { decisionDueAt: await decisionDue(tx) } });
      }
    }),
  );

  const final = await db.select({ id: disputes.id }).from(disputes).where(and(eq(disputes.status, 'decided'), lte(disputes.appealUntil, sql`now()`)));
  await each(final.map((one) => one.id), (id) =>
    db.transaction(async (tx) => {
      const dispute = await lockDispute(tx, { id });
      if (dispute.status === 'decided') await close(tx, null, dispute, await decisionOf(tx, id));
    }),
  );
  return moved;
}
