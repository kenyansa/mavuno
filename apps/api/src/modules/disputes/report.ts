import { addWorkingDays, problemsOf, type ReportProblem } from '@mavuno/shared';
import { eq, sql } from 'drizzle-orm';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { tell } from '../accounts/index.ts';
import { readSettings } from '../admin/index.ts';
import { audit } from '../audit/index.ts';
import { preparePicture, type PhotoStore } from '../listings/index.ts';
import { freezeLot, lotInDispute } from '../orders/index.ts';
import { addReport } from '../trust/index.ts';
import { lockDispute, moveDispute } from './change.ts';
import { appeals, disputePhotos, disputes, type DisputeRow } from './tables.ts';

const HOUR = 3_600_000;
const later = (hours: number): Date => new Date(Date.now() + hours * HOUR);

export async function decisionDue(tx: Db): Promise<Date> {
  const { dispute_decision_days: days } = await readSettings(tx, 'dispute_decision_days');
  return addWorkingDays(new Date(), days);
}

/** From when a problem with a pickup can be reported. Before that, both sides can still cancel. */
export async function reportableFrom(db: Db, pickupAt: string): Promise<Date> {
  const { report_hours_before: hours } = await readSettings(db, 'report_hours_before');
  return new Date(Date.parse(pickupAt) - hours * HOUR);
}

/** One side says that something went wrong. The money waits, and the other side is asked. */
export async function reportProblem(db: Db, keys: Keys, userId: string, lotId: string, { kind, reason }: ReportProblem): Promise<void> {
  await db.transaction(async (tx) => {
    const { lot, side } = await lotInDispute(tx, userId, lotId);
    if (!problemsOf(side).includes(kind)) throw new Refusal(400, 'invalid_input', ['kind']);
    if (lot.status !== 'booked') throw new Refusal(409, 'lot_changed');
    if (new Date() < (await reportableFrom(tx, lot.pickupAt))) throw new Refusal(409, 'too_early_to_report');
    const { dispute_answer_hours: hours } = await readSettings(tx, 'dispute_answer_hours');
    const answerDueAt = later(hours);
    await open(tx, keys, userId, lotId, { openedBy: userId, kind, reason, status: 'waiting_for_answer', answerDueAt });
  });
}

/** Nobody said how the pickup went, so support has to find out. */
export async function openForSilence(db: Db, keys: Keys, lotId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await open(tx, keys, null, lotId, { kind: 'no_answer', status: 'waiting_for_decision', decisionDueAt: await decisionDue(tx) });
  });
}

type Opening = Pick<typeof disputes.$inferInsert, 'openedBy' | 'kind' | 'reason' | 'status' | 'answerDueAt' | 'decisionDueAt'>;
async function open(tx: Db, keys: Keys, actorId: string | null, lotId: string, values: Opening): Promise<void> {
  const { sold, listingId, ...sides } = await freezeLot(tx, actorId, lotId);
  const [added] = await tx.insert(disputes).values({ ...values, ...sides, lotId }).returning({ id: disputes.id });
  await audit(tx, { actorId, action: 'dispute.opened', entityType: 'dispute', entityId: added?.id ?? '', toStatus: values.status });
  if (values.kind === 'unsafe') {
    await addReport(tx, keys, { reporterId: sides.buyerId, reportedId: sides.farmerId, lotId, listingId, kind: 'unsafe_food', text: values.reason ?? '' });
  }
  const answerBy = values.answerDueAt?.toISOString() ?? null;
  for (const userId of [sides.buyerId, sides.farmerId]) {
    if (userId !== actorId) await tell(tx, keys, userId, 'problem_reported', `${lotId}:${userId}`, { ...sold, answerBy }, null);
  }
}

/** The dispute about someone's own lot. Anyone else is told that there is none. */
export async function lockOwn(tx: Db, userId: string, lotId: string): Promise<DisputeRow> {
  const dispute = await lockDispute(tx, { lotId });
  if (userId !== dispute.buyerId && userId !== dispute.farmerId) throw new Refusal(404, 'not_found');
  return dispute;
}

export const mayAnswer = (dispute: DisputeRow, userId: string): boolean =>
  dispute.answer === null &&
  dispute.openedBy !== userId &&
  (dispute.status === 'waiting_for_answer' || (dispute.status === 'waiting_for_decision' && dispute.openedBy !== null));

/** The other side's story. Late is better than never, as long as nothing was decided. */
export async function answerDispute(db: Db, userId: string, lotId: string, answer: string): Promise<void> {
  await db.transaction(async (tx) => {
    const dispute = await lockOwn(tx, userId, lotId);
    if (!mayAnswer(dispute, userId)) throw new Refusal(409, 'dispute_changed');
    const change = { answer, answeredAt: new Date(), decisionDueAt: dispute.decisionDueAt ?? (await decisionDue(tx)) };
    await moveDispute(tx, dispute, { actorId: userId, to: 'waiting_for_decision', change });
  });
}

/** Photos help only while someone still has to decide. */
export const TAKES_PHOTOS: readonly DisputeRow['status'][] = ['waiting_for_answer', 'waiting_for_decision', 'appealed'];

export async function addDisputePhoto(db: Db, store: PhotoStore, userId: string, lotId: string, file: Buffer): Promise<string> {
  const mayAdd = async (tx: Db) => {
    const dispute = await lockOwn(tx, userId, lotId);
    if (!TAKES_PHOTOS.includes(dispute.status)) throw new Refusal(409, 'dispute_changed');
    const { dispute_photos_per_person: most } = await readSettings(tx, 'dispute_photos_per_person');
    const own = sql`${disputePhotos.disputeId} = ${dispute.id} AND ${disputePhotos.submittedBy} = ${userId}`;
    if ((await tx.$count(disputePhotos, own)) >= most) throw new Refusal(409, 'too_many_photos');
    return dispute;
  };
  // Before the hard work, and again below: the lock should not be held while a picture is drawn.
  await db.transaction(mayAdd);
  const { picture } = await preparePicture(file);
  const storageKey = await store.save(picture);
  try {
    return await db.transaction(async (tx) => {
      const { id: disputeId } = await mayAdd(tx);
      const [added] = await tx.insert(disputePhotos).values({ disputeId, submittedBy: userId, storageKey }).returning({ id: disputePhotos.id });
      await audit(tx, { actorId: userId, action: 'dispute.photo_added', entityType: 'dispute', entityId: disputeId });
      return added?.id ?? '';
    });
  } catch (error) {
    await store.remove(storageKey);
    throw error;
  }
}

/** Each side may ask once for someone else to look at it again. */
export async function mayAppeal(db: Db, dispute: DisputeRow, userId: string): Promise<boolean> {
  if (dispute.status === 'appealed') {
    return !(await db.$count(appeals, sql`${appeals.disputeId} = ${dispute.id} AND ${appeals.appellantId} = ${userId}`));
  }
  return dispute.status === 'decided' && dispute.appealUntil !== null && dispute.appealUntil > new Date() && !hasAccepted(dispute, userId);
}

export const hasAccepted = (dispute: DisputeRow, userId: string): boolean =>
  (userId === dispute.buyerId ? dispute.buyerAcceptedAt : dispute.farmerAcceptedAt) !== null;

export async function appealDispute(db: Db, keys: Keys, userId: string, lotId: string, reason: string): Promise<void> {
  await db.transaction(async (tx) => {
    const dispute = await lockOwn(tx, userId, lotId);
    if (!(await mayAppeal(tx, dispute, userId))) throw new Refusal(409, 'dispute_changed');
    await tx.insert(appeals).values({ disputeId: dispute.id, appellantId: userId, reason });
    await audit(tx, { actorId: userId, action: 'dispute.appealed', entityType: 'dispute', entityId: dispute.id });
    if (dispute.status === 'appealed') return;
    await moveDispute(tx, dispute, { actorId: userId, to: 'appealed', change: { decisionDueAt: await decisionDue(tx) } });
    const other = userId === dispute.buyerId ? dispute.farmerId : dispute.buyerId;
    const { lot } = await lotInDispute(tx, other, lotId);
    await tell(tx, keys, other, 'dispute_appealed', dispute.id, { reference: lot.reference }, null);
  });
}

/** For tests and timers: disputes that are past their time for an answer. */
export const isLate = (now = sql`now()`) => sql`${eq(disputes.status, 'waiting_for_answer')} AND ${disputes.answerDueAt} <= ${now}`;
