import { consequenceOf, needsAdmin, type Consequence, type DecideAppeal, type GiveStrike, type MyStanding, type Severity, type Standing } from '@mavuno/shared';
import { and, count, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { brokenConstraint, Refusal } from '../../lib/errors.ts';
import { endedLimits, findTrader, setStanding, tell } from '../accounts/index.ts';
import { readSettings } from '../admin/index.ts';
import { audit } from '../audit/index.ts';
import type { Lots } from './ratings.ts';
import { strikeAppeals, strikes, type AppealRow, type StrikeRow } from './tables.ts';

const DAY = 24 * 3_600_000;
const counts = (userId: string) => and(eq(strikes.userId, userId), isNull(strikes.removedAt), gt(strikes.expiresAt, sql`now()`));

/** What one more strike of each severity would bring today. */
export async function nextConsequences(db: Db, userId: string): Promise<Record<Severity, Consequence>> {
  const rows = await db.select({ severity: strikes.severity, before: count() }).from(strikes).where(counts(userId)).groupBy(strikes.severity);
  const next = (severity: Severity) => consequenceOf(severity, rows.find((row) => row.severity === severity)?.before ?? 0);
  return { minor: next('minor'), serious: next('serious'), severe: next('severe') };
}

/**
 * Makes the account match its strikes. Worked out anew each time, so that taking one strike back cannot
 * free somebody whom another one still holds.
 */
async function applyStrikes(tx: Db, actorId: string | null, userId: string): Promise<void> {
  const user = await findTrader(tx, userId, true);
  const held = await tx.select().from(strikes).where(and(eq(strikes.userId, userId), isNull(strikes.removedAt)));
  const now = new Date();
  const holds = (to: Standing) => held.filter((one) => one.consequence === to && (one.until === null || one.until > now));
  for (const to of ['banned', 'suspended', 'limited'] as const) {
    const these = holds(to);
    if (!these.length) continue;
    // Without an end, or the latest end.
    const ends = these.map((one) => one.until?.getTime() ?? Infinity);
    const last = Math.max(...ends);
    return setStanding(tx, actorId, user, to, last === Infinity ? null : new Date(last));
  }
  await setStanding(tx, actorId, user, 'active', null);
}

/** A member of staff confirms a breach. The system works out what it brings, by the table in the rules. */
export async function giveStrike(db: Db, keys: Keys, lots: Lots, staff: { id: string; isAdmin: boolean }, userId: string, input: GiveStrike): Promise<void> {
  await db.transaction(async (tx) => {
    // Locked, so that two strikes at the same moment count each other.
    await findTrader(tx, userId, true);
    const consequence = (await nextConsequences(tx, userId))[input.severity];
    if (consequence !== input.consequence) throw new Refusal(409, 'already_decided');
    if (needsAdmin(consequence) && !staff.isAdmin) throw new Refusal(403, 'needs_admin');
    if (input.lotId) {
      const lot = await lots.lotOf(tx, userId, input.lotId);
      if (!lot) throw new Refusal(404, 'not_found');
      // Drought, flood, illness and blocked roads, reported early, bring no strike.
      if (lot.status === 'cancelled_by_farmer' && lot.brokenBy === null) throw new Refusal(409, 'honest_reason');
    }
    const settings = await readSettings(tx, 'strike_months', 'limit_days', 'suspension_days');
    const days = consequence === 'limited' ? settings.limit_days : consequence === 'suspended' && input.severity !== 'severe' ? settings.suspension_days : null;
    const until = days === null ? null : new Date(Date.now() + days * DAY);
    const { severity, rule, reason, lotId } = input;
    const [strike] = await tx
      .insert(strikes)
      .values({
        userId, severity, rule, reason, lotId, consequence, until, givenBy: staff.id,
        expiresAt: sql`now() + make_interval(months => ${settings.strike_months})`,
      })
      .returning();
    if (!strike) throw new Error('The strike was not saved');
    await audit(tx, { actorId: staff.id, action: 'strike.given', entityType: 'strike', entityId: strike.id, reason, details: { userId, severity, rule, consequence } });
    await applyStrikes(tx, staff.id, userId);
    await tell(tx, keys, userId, 'strike_given', strike.id, { rule, consequence, until: until?.toISOString() ?? null }, null);
  });
}

async function lockStrike(tx: Db, id: string): Promise<StrikeRow> {
  const [strike] = await tx.select().from(strikes).where(eq(strikes.id, id)).for('update');
  if (!strike) throw new Refusal(404, 'not_found');
  return strike;
}

const samePerson = (error: unknown): never => {
  if (['strikes_two_people', 'strike_appeals_other_person'].includes(brokenConstraint(error) ?? '')) throw new Refusal(403, 'needs_other_person');
  throw error;
};

const waitsForReview = (strike: StrikeRow): boolean => strike.severity === 'severe' && strike.reviewedBy === null && strike.removedAt === null;

/** A second person looks at a severe breach: a ban, or the strike is taken back. */
export async function reviewStrike(db: Db, keys: Keys, staffId: string, id: string, ban: boolean): Promise<void> {
  await db
    .transaction(async (tx) => {
      const strike = await lockStrike(tx, id);
      if (!waitsForReview(strike)) throw new Refusal(409, 'already_decided');
      await tx
        .update(strikes)
        .set(ban ? { reviewedBy: staffId, consequence: 'banned' } : { reviewedBy: staffId, removedAt: sql`now()` })
        .where(eq(strikes.id, id));
      await audit(tx, { actorId: staffId, action: 'strike.reviewed', entityType: 'strike', entityId: id, details: { ban } });
      await applyStrikes(tx, staffId, strike.userId);
      if (ban) await tell(tx, keys, strike.userId, 'strike_given', `${id}:ban`, { rule: strike.rule, consequence: 'banned', until: null }, null);
      else await tell(tx, keys, strike.userId, 'strike_removed', id, { rule: strike.rule }, null);
    })
    .catch(samePerson);
}

const appealUntil = (strike: StrikeRow, appeal: AppealRow | null, days: number): Date | null => {
  const until = new Date(strike.createdAt.getTime() + days * DAY);
  return appeal || strike.removedAt || until <= new Date() ? null : until;
};

/** The person asks for someone else to look again. Once, within 14 days. */
export async function appealStrike(db: Db, userId: string, id: string, reason: string): Promise<void> {
  await db.transaction(async (tx) => {
    const strike = await lockStrike(tx, id);
    if (strike.userId !== userId) throw new Refusal(404, 'not_found');
    const [appeal] = await tx.select().from(strikeAppeals).where(eq(strikeAppeals.strikeId, id));
    const { strike_appeal_days: days } = await readSettings(tx, 'strike_appeal_days');
    if (!appealUntil(strike, appeal ?? null, days)) throw new Refusal(409, 'appeal_closed');
    await tx.insert(strikeAppeals).values({ strikeId: id, givenBy: strike.givenBy, reason });
    await audit(tx, { actorId: userId, action: 'strike.appealed', entityType: 'strike', entityId: id });
  });
}

/** Someone who had no part in it decides the appeal. */
export async function decideAppeal(db: Db, keys: Keys, staffId: string, id: string, { remove, answer }: DecideAppeal): Promise<void> {
  await db
    .transaction(async (tx) => {
      const strike = await lockStrike(tx, id);
      if (strike.reviewedBy === staffId) throw new Refusal(403, 'needs_other_person');
      const { rowCount } = await tx
        .update(strikeAppeals)
        .set({ outcome: remove ? 'removed' : 'upheld', answer, decidedBy: staffId, decidedAt: sql`now()` })
        .where(and(eq(strikeAppeals.strikeId, id), isNull(strikeAppeals.outcome)));
      if (!rowCount || strike.removedAt) throw new Refusal(409, 'already_decided');
      if (remove) await tx.update(strikes).set({ removedAt: sql`now()` }).where(eq(strikes.id, id));
      await audit(tx, { actorId: staffId, action: 'strike.appeal_decided', entityType: 'strike', entityId: id, reason: answer, details: { remove } });
      await applyStrikes(tx, staffId, strike.userId);
      await tell(tx, keys, strike.userId, remove ? 'strike_removed' : 'strike_upheld', id, { rule: strike.rule }, null);
    })
    .catch(samePerson);
}

/** Frees the accounts whose time is over. Safe to repeat. */
export async function endLimits(db: Db): Promise<number> {
  const ids = await endedLimits(db);
  for (const id of ids) await db.transaction((tx) => applyStrikes(tx, null, id));
  return ids.length;
}

const stateOf = (strike: StrikeRow) => (strike.removedAt ? 'removed' : strike.expiresAt > new Date() ? 'counts' : 'expired');
/** Someone's strikes, the newest first, with their appeals. */
export async function strikesOf(db: Db, userId: string) {
  const rows = await db
    .select()
    .from(strikes)
    .leftJoin(strikeAppeals, eq(strikeAppeals.strikeId, strikes.id))
    .where(eq(strikes.userId, userId))
    .orderBy(desc(strikes.id));
  return rows.map(({ strikes: strike, strike_appeals: appeal }) => {
    const { id, severity, rule, reason, consequence, until, expiresAt, createdAt } = strike;
    return {
      strike, appeal,
      shown: {
        id, severity, rule, reason, consequence, state: stateOf(strike),
        until: until?.toISOString() ?? null, expiresAt: expiresAt.toISOString(), createdAt: createdAt.toISOString(),
        appeal: appeal && { reason: appeal.reason, outcome: appeal.outcome, answer: appeal.answer },
      },
    } as const;
  });
}

export async function myStanding(db: Db, userId: string): Promise<MyStanding> {
  const user = await findTrader(db, userId);
  const isOver = user.until !== null && user.until <= new Date();
  const { strike_appeal_days: days } = await readSettings(db, 'strike_appeal_days');
  return {
    standing: isOver ? 'active' : user.status,
    until: isOver ? null : (user.until?.toISOString() ?? null),
    strikes: (await strikesOf(db, userId)).map(({ strike, appeal, shown }) => ({ ...shown, appealUntil: appealUntil(strike, appeal, days)?.toISOString() ?? null })),
  };
}

/** What a member of staff may do with each strike. The database has the last word on the same person. */
export function strikeActions(strike: StrikeRow, appeal: AppealRow | null, staff: { id: string; isAdmin: boolean }): ('review' | 'decide_appeal')[] {
  const may: ('review' | 'decide_appeal')[] = [];
  const isOther = staff.id !== strike.givenBy && staff.id !== strike.reviewedBy;
  if (waitsForReview(strike) && isOther && staff.isAdmin) may.push('review');
  if (appeal && !appeal.outcome && !strike.removedAt && isOther) may.push('decide_appeal');
  return may;
}

/** Strikes that wait for a second person. */
export async function waitingStrikes(db: Db) {
  const rows = await db
    .select()
    .from(strikes)
    .leftJoin(strikeAppeals, eq(strikeAppeals.strikeId, strikes.id))
    .where(and(isNull(strikes.removedAt), sql`((${strikeAppeals.strikeId} IS NOT NULL AND ${strikeAppeals.outcome} IS NULL) OR (${strikes.severity} = 'severe' AND ${strikes.reviewedBy} IS NULL))`))
    .orderBy(strikes.id)
    .limit(200);
  return rows.map(({ strikes: strike, strike_appeals: appeal }) => ({
    strikeId: strike.id, userId: strike.userId, why: appeal && !appeal.outcome ? 'appeal' as const : 'review' as const,
    createdAt: (appeal?.createdAt ?? strike.createdAt).toISOString(),
  }));
}
