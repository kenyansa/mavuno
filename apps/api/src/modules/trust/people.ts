import { NO_RECORD, type ConductQueue, type PersonPage } from '@mavuno/shared';
import { asc, desc, eq, or } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { findTrader } from '../accounts/index.ts';
import { recordsOf } from './records.ts';
import { myStanding, nextConsequences, strikeActions, strikesOf, waitingStrikes } from './strikes.ts';
import { flags, reports, type FlagRow, type ReportRow } from './tables.ts';

const shownFlag = ({ id, kind, userId, otherUserId, times, status, createdAt }: FlagRow) =>
  ({ id, kind, userId, otherUserId, times, status, createdAt: createdAt.toISOString() });
/** Who sent it is left out, also for staff. The audit log knows. */
const shownReport = ({ id, kind, text, reportedId, lotId, listingId, status, createdAt }: ReportRow) =>
  ({ id, kind, text, reportedId, lotId, listingId, status, createdAt: createdAt.toISOString() });

export async function conductQueue(db: Db): Promise<ConductQueue> {
  const open = {
    reports: await db.select().from(reports).where(eq(reports.status, 'open')).orderBy(asc(reports.id)).limit(200),
    flags: await db.select().from(flags).where(eq(flags.status, 'open')).orderBy(asc(flags.id)).limit(200),
  };
  return { reports: open.reports.map(shownReport), flags: open.flags.map(shownFlag), waiting: await waitingStrikes(db) };
}

export async function personPage(db: Db, staff: { id: string; isAdmin: boolean }, id: string): Promise<PersonPage> {
  const { roles, trustLevel } = await findTrader(db, id);
  const { standing, until } = await myStanding(db, id);
  const about = {
    reports: await db.select().from(reports).where(eq(reports.reportedId, id)).orderBy(desc(reports.id)).limit(100),
    flags: await db.select().from(flags).where(or(eq(flags.userId, id), eq(flags.otherUserId, id))).orderBy(desc(flags.id)).limit(100),
  };
  return {
    id, roles, standing, until, trustLevel,
    record: (await recordsOf(db, [id])).get(id) ?? NO_RECORD,
    strikes: (await strikesOf(db, id)).map(({ strike, appeal, shown }) => ({ ...shown, may: strikeActions(strike, appeal, staff) })),
    reports: about.reports.map(shownReport),
    flags: about.flags.map(shownFlag),
    next: await nextConsequences(db, id),
  };
}
