import { shareOut, type Dispute, type DisputeAction, type DisputedLot, type DisputeQueue, type MyDispute, type Side, type StaffDispute } from '@mavuno/shared';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import type { PhotoStore } from '../listings/index.ts';
import { lotInDispute, lotsInWords } from '../orders/index.ts';
import { hasAccepted, mayAnswer, mayAppeal, reportableFrom, TAKES_PHOTOS } from './report.ts';
import { appeals, decisions, disputePhotos, disputes, type DecisionRow, type DisputeRow } from './tables.ts';

const inFull = (lot: DisputedLot, row: DecisionRow) => {
  const { farmerCents, buyerCents } = shareOut(lot, row.farmerShareCents);
  return { round: row.round, outcome: row.outcome, farmerCents, buyerCents, reason: row.reason, createdAt: row.createdAt.toISOString() };
};
const takesEffect = (row: DecisionRow) => !row.needsCheck || row.checkResult === 'approved';

async function describe(db: Db, row: DisputeRow, lot: DisputedLot): Promise<{ dispute: Dispute; all: DecisionRow[] }> {
  const sideOf = (userId: string): Side => (userId === row.buyerId ? 'buyer' : 'farmer');
  const ofThis = { photos: eq(disputePhotos.disputeId, row.id), decisions: eq(decisions.disputeId, row.id), appeals: eq(appeals.disputeId, row.id) };
  const photos = await db.select().from(disputePhotos).where(ofThis.photos).orderBy(asc(disputePhotos.id));
  const all = await db.select().from(decisions).where(ofThis.decisions).orderBy(asc(decisions.id));
  const asked = await db.select().from(appeals).where(ofThis.appeals).orderBy(asc(appeals.id));
  const dispute = {
    id: row.id,
    kind: row.kind,
    status: row.status,
    openedBy: row.openedBy ? sideOf(row.openedBy) : null,
    reason: row.reason,
    answer: row.answer,
    answerDueAt: row.answerDueAt?.toISOString() ?? null,
    decisionDueAt: row.decisionDueAt?.toISOString() ?? null,
    appealUntil: row.appealUntil?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    photos: photos.map((photo) => ({ id: photo.id, by: sideOf(photo.submittedBy) })),
    // What one person proposed is nobody's business until the second has agreed.
    decisions: all.filter(takesEffect).map((one) => inFull(lot, one)),
    appeals: asked.map((one) => ({ by: sideOf(one.appellantId), reason: one.reason, createdAt: one.createdAt.toISOString() })),
  };
  return { dispute, all };
}

/** Someone's own lot, its dispute if there is one, and what they can do. */
export async function myDispute(db: Db, userId: string, lotId: string): Promise<MyDispute> {
  const { lot, side } = await lotInDispute(db, userId, lotId);
  const [row] = await db.select().from(disputes).where(eq(disputes.lotId, lotId));
  if (!row) {
    const mayReport = lot.status === 'booked' && new Date() >= (await reportableFrom(db, lot.pickupAt));
    return { lot, side, dispute: null, may: mayReport ? ['report'] : [] };
  }
  const may: DisputeAction[] = [];
  if (mayAnswer(row, userId)) may.push('answer');
  if (TAKES_PHOTOS.includes(row.status)) may.push('add_photo');
  if (row.status === 'decided' && !hasAccepted(row, userId)) may.push('accept');
  if (await mayAppeal(db, row, userId)) may.push('appeal');
  return { lot, side, dispute: (await describe(db, row, lot)).dispute, may };
}

/** What support has to decide, the most urgent first. */
export async function disputeQueue(db: Db, staffId: string): Promise<DisputeQueue> {
  // The demo's visitors see those of their own cast only, and our own people none of them.
  const isTheirs = sql`cast_of(${disputes.farmerId}) IS NOT DISTINCT FROM cast_of(${staffId})`;
  const rows = await db.select().from(disputes).where(and(ne(disputes.status, 'closed'), isTheirs)).orderBy(asc(disputes.decisionDueAt), asc(disputes.id)).limit(200);
  const lots = await lotsInWords(db, rows.map((row) => row.lotId));
  return rows.map(({ id, lotId, kind, status, decisionDueAt, createdAt }) => ({
    id, kind, status, reference: lots.get(lotId)?.reference ?? '',
    decisionDueAt: decisionDueAt?.toISOString() ?? null, createdAt: createdAt.toISOString(),
  }));
}

/** Who the two sides of a dispute are. */
export async function disputeBetween(db: Db, id: string): Promise<{ buyerId: string; farmerId: string } | null> {
  const [row] = await db.select({ buyerId: disputes.buyerId, farmerId: disputes.farmerId }).from(disputes).where(eq(disputes.id, id));
  return row ?? null;
}

export async function staffDispute(db: Db, staffId: string, id: string): Promise<StaffDispute> {
  const [row] = await db.select().from(disputes).where(eq(disputes.id, id));
  const lot = row && (await lotsInWords(db, [row.lotId])).get(row.lotId);
  if (!row || !lot) throw new Refusal(404, 'not_found');
  const { dispute, all } = await describe(db, row, lot);
  const proposed = all.find((one) => one.needsCheck && one.checkResult === null);
  const first = all.find((one) => one.round === 1 && takesEffect(one));
  const may: StaffDispute['may'] = [];
  // The database has the last word on this. Here it only hides what would be refused.
  if (row.status === 'waiting_for_decision' || (row.status === 'appealed' && first?.decidedBy !== staffId && first?.checkedBy !== staffId)) may.push('decide');
  if (proposed && proposed.decidedBy !== staffId && (proposed.round === 1 || first?.decidedBy !== staffId)) may.push('check');
  return { lot, dispute, may, proposed: proposed ? inFull(lot, proposed) : null };
}

async function photoOf(db: Db, store: PhotoStore, disputeId: string, photoId: string): Promise<Buffer> {
  const [photo] = await db.select().from(disputePhotos).where(and(eq(disputePhotos.id, photoId), eq(disputePhotos.disputeId, disputeId)));
  if (!photo) throw new Refusal(404, 'not_found');
  return store.read(photo.storageKey);
}
export const staffDisputePhoto = photoOf;
export async function myDisputePhoto(db: Db, store: PhotoStore, userId: string, lotId: string, photoId: string): Promise<Buffer> {
  await lotInDispute(db, userId, lotId);
  const [dispute] = await db.select({ id: disputes.id }).from(disputes).where(eq(disputes.lotId, lotId));
  if (!dispute) throw new Refusal(404, 'not_found');
  return photoOf(db, store, dispute.id, photoId);
}
