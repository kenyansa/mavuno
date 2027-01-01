import type { FlagKind, Handled } from '@mavuno/shared';
import { and, eq, gt, or, sql } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { samePayoutPhones } from '../accounts/index.ts';
import { readSettings } from '../admin/index.ts';
import { audit } from '../audit/index.ts';
import { copiedPhotos } from '../listings/index.ts';
import { flags } from './tables.ts';

export interface Noticed {
  userId: string;
  otherUserId?: string;
  times: number;
}
/** What other modules can notice, over so many days. The worker passes these in, because those modules use this one. */
export interface Watchers {
  repeatedPairs: (db: Db, days: number, atLeast: number) => Promise<Noticed[]>;
  oftenCancel: (db: Db, days: number, atLeast: number) => Promise<Noticed[]>;
  neverAccept: (db: Db, days: number, atLeast: number) => Promise<Noticed[]>;
}

/** Raises a flag for a person to look at. It changes nothing for the user, because there may be an honest reason. */
export async function raiseFlag(db: Db, kind: FlagKind, { userId, otherUserId, times }: Noticed, days: number): Promise<boolean> {
  const same = and(eq(flags.kind, kind), eq(flags.userId, userId), sql`${flags.otherUserId} IS NOT DISTINCT FROM ${otherUserId ?? null}::uuid`);
  // What staff have looked at is not news again the next night.
  const isKnown = and(same, or(eq(flags.status, 'open'), gt(flags.createdAt, sql`now() - make_interval(days => ${days})`)));
  if (await db.$count(flags, isKnown)) return false;
  return db.transaction(async (tx) => {
    const [added] = await tx.insert(flags).values({ kind, userId, otherUserId: otherUserId ?? null, times }).onConflictDoNothing().returning({ id: flags.id });
    if (!added) return false;
    await audit(tx, { actorId: null, action: 'flag.raised', entityType: 'flag', entityId: added.id, details: { kind } });
    return true;
  });
}

/** Looks for what the rules say is flagged. Once a night, and safe to repeat. Gives how many are new. */
export async function raiseFlags(db: Db, watch: Watchers): Promise<number> {
  const { flag_days: days, flag_pair_orders: pairs, flag_cancellations: cancellations, flag_requests: requests } = await readSettings(
    db, 'flag_days', 'flag_pair_orders', 'flag_cancellations', 'flag_requests',
  );
  const noticed: [FlagKind, Noticed[]][] = [
    ['same_payout_phone', await samePayoutPhones(db)],
    ['repeat_pair', await watch.repeatedPairs(db, days, pairs)],
    ['cancels_after_contact', await watch.oftenCancel(db, days, cancellations)],
    ['never_accepts', await watch.neverAccept(db, days, requests)],
    ['copied_photo', await copiedPhotos(db, days)],
  ];
  let raised = 0;
  for (const [kind, found] of noticed) for (const one of found) if (await raiseFlag(db, kind, one, days)) raised += 1;
  return raised;
}

export async function handleFlag(db: Db, staffId: string, id: string, result: Handled): Promise<void> {
  await db.transaction(async (tx) => {
    const { rowCount } = await tx.update(flags).set({ status: result, handledBy: staffId }).where(and(eq(flags.id, id), eq(flags.status, 'open')));
    if (!rowCount) throw new Refusal(409, 'already_decided');
    await audit(tx, { actorId: staffId, action: 'flag.handled', entityType: 'flag', entityId: id, fromStatus: 'open', toStatus: result });
  });
}
