import { NO_RECORD, type LotStatus, type MyRatings, type Rate, type Side } from '@mavuno/shared';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { brokenConstraint, Refusal } from '../../lib/errors.ts';
import { readSettings } from '../admin/index.ts';
import { audit } from '../audit/index.ts';
import { recordsOf } from './records.ts';
import { ratings, shownRatings } from './tables.ts';

interface Ended {
  buyerId: string;
  farmerId: string;
  status: LotStatus;
  endedAt: Date | null;
}
interface LotFacts extends Ended {
  listingId: string;
  brokenBy: 'buyer' | 'farmer' | 'both' | null;
}
/** What this module needs to know about lots. The orders module uses this one, so the app passes these in. */
export interface Lots {
  lotOf: (db: Db, userId: string, lotId: string) => Promise<LotFacts | null>;
  sidesOf: (db: Db, lotId: string) => Promise<Record<Side, string> | null>;
  referencesOf: (db: Db, lotIds: string[]) => Promise<Map<string, string>>;
}

/** The two have really met, or should have. A booking that was cancelled says nothing about the produce. */
const RATED: readonly LotStatus[] = ['completed', 'refunded', 'split'];
const DAY = 24 * 3_600_000;
const closesAt = ({ status, endedAt }: Pick<Ended, 'status' | 'endedAt'>, days: number): Date | null =>
  endedAt && RATED.includes(status) ? new Date(endedAt.getTime() + days * DAY) : null;

/** Says how the other side did. Once, and while the other side's rating is still hidden (or both are in). */
export async function rate(db: Db, lots: Lots, raterId: string, lotId: string, { score, comment }: Rate): Promise<void> {
  const lot = await lots.lotOf(db, raterId, lotId);
  if (!lot) throw new Refusal(404, 'not_found');
  const { rating_days: days } = await readSettings(db, 'rating_days');
  const until = closesAt(lot, days);
  if (!until || until <= new Date()) throw new Refusal(409, 'rating_closed');
  const { buyerId, farmerId } = lot;
  const ratedId = raterId === buyerId ? farmerId : buyerId;
  await db
    .transaction(async (tx) => {
      await tx.insert(ratings).values({ lotId, buyerId, farmerId, raterId, ratedId, score, comment });
      await audit(tx, { actorId: raterId, action: 'lot.rated', entityType: 'lot', entityId: lotId, details: { score } });
    })
    .catch((error: unknown) => {
      if (brokenConstraint(error) === 'ratings_once') throw new Refusal(409, 'already_rated');
      throw error;
    });
}

/** Which of these lots the reader can still rate, and until when. */
export async function openRatings(db: Db, reader: 'buyer' | 'farmer', rows: (Ended & { id: string })[]): Promise<Map<string, Date>> {
  const { rating_days: days } = await readSettings(db, 'rating_days');
  const open = rows.flatMap((row) => {
    const until = closesAt(row, days);
    return until && until > new Date() ? [{ row, until }] : [];
  });
  const own = eq(ratings.raterId, reader === 'buyer' ? ratings.buyerId : ratings.farmerId);
  const done = await db.select({ lotId: ratings.lotId }).from(ratings).where(and(own, inArray(ratings.lotId, open.map(({ row }) => row.id))));
  const rated = new Set(done.map((one) => one.lotId));
  return new Map(open.filter(({ row }) => !rated.has(row.id)).map(({ row, until }) => [row.id, until]));
}

/** What others said about someone, for that person alone. */
export async function myRatings(db: Db, lots: Lots, userId: string): Promise<MyRatings> {
  const rows = await db.select().from(shownRatings).where(eq(shownRatings.ratedId, userId)).orderBy(desc(shownRatings.createdAt)).limit(100);
  const references = await lots.referencesOf(db, rows.map((row) => row.lotId));
  return {
    record: (await recordsOf(db, [userId])).get(userId) ?? NO_RECORD,
    ratings: rows.map(({ id, lotId, score, comment, createdAt }) => ({
      id, score, comment, createdAt: createdAt.toISOString(), reference: references.get(lotId) ?? '',
    })),
  };
}
