import type { Handled, SendReport } from '@mavuno/shared';
import { and, eq, gt, sql } from 'drizzle-orm';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { tell } from '../accounts/index.ts';
import { readSettings } from '../admin/index.ts';
import { audit } from '../audit/index.ts';
import { hideListing, sellerOf, showListing } from '../listings/index.ts';
import type { Lots } from './ratings.ts';
import { reports } from './tables.ts';

type NewReport = typeof reports.$inferInsert;

/** Someone points out a listing, or how the other side of a booking behaves. */
export async function sendReport(db: Db, keys: Keys, lots: Lots, reporterId: string, input: SendReport): Promise<void> {
  await db.transaction(async (tx) => {
    // One person's reports wait for each other, or many at once would all pass the limit.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('reports ' || ${reporterId}::text, 0))`);
    const { reports_per_day: most } = await readSettings(tx, 'reports_per_day');
    const today = and(eq(reports.reporterId, reporterId), gt(reports.createdAt, sql`now() - interval '1 day'`));
    if ((await tx.$count(reports, today)) >= most) throw new Refusal(429, 'too_many_reports');
    const about = await aboutWhom(tx, lots, reporterId, input);
    if (about.reportedId === reporterId) throw new Refusal(409, 'own_harvest');
    if (!(await addReport(tx, keys, { ...about, reporterId, kind: input.kind, text: input.text }))) throw new Refusal(409, 'already_reported');
  });
}

async function aboutWhom(tx: Db, lots: Lots, reporterId: string, input: SendReport) {
  if ('listingId' in input) return { reportedId: await sellerOf(tx, input.listingId), listingId: input.listingId, lotId: null };
  const lot = await lots.lotOf(tx, reporterId, input.lotId);
  if (!lot) throw new Refusal(404, 'not_found');
  return { reportedId: lot.buyerId === reporterId ? lot.farmerId : lot.buyerId, listingId: lot.listingId, lotId: input.lotId };
}

/** Saves a report, unless the same one is open already. Food that may not be safe disappears from search at once, and not when somebody has time (rule F7). */
export async function addReport(tx: Db, keys: Keys, report: NewReport): Promise<boolean> {
  const [added] = await tx.insert(reports).values(report).onConflictDoNothing().returning({ id: reports.id });
  if (!added) return false;
  const { id } = added;
  await audit(tx, { actorId: report.reporterId, action: 'report.sent', entityType: 'report', entityId: id, details: { kind: report.kind } });
  if (report.kind !== 'unsafe_food' || !report.listingId) return true;
  const farmerId = await sellerOf(tx, report.listingId);
  const hidden = farmerId === report.reportedId ? await hideListing(tx, report.listingId) : null;
  if (hidden) await tell(tx, keys, farmerId, 'listing_hidden', id, hidden, null);
  return true;
}

/** Staff have looked at it. A listing that turned out to be safe comes back. */
export async function handleReport(db: Db, staffId: string, id: string, result: Handled): Promise<void> {
  await db.transaction(async (tx) => {
    const [report] = await tx
      .update(reports)
      .set({ status: result, handledBy: staffId })
      .where(and(eq(reports.id, id), eq(reports.status, 'open')))
      .returning();
    if (!report) throw new Refusal(409, 'already_decided');
    await audit(tx, { actorId: staffId, action: 'report.handled', entityType: 'report', entityId: id, fromStatus: 'open', toStatus: result });
    if (report.kind !== 'unsafe_food' || !report.listingId || result !== 'dismissed') return;
    // Locked by the listing first, so that two reports dismissed at the same moment see each other.
    const unsafe = and(eq(reports.listingId, report.listingId), eq(reports.kind, 'unsafe_food'), sql`${reports.status} <> 'dismissed'`);
    await showListing(tx, staffId, report.listingId, async () => (await tx.$count(reports, unsafe)) === 0);
  });
}
