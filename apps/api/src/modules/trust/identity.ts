import { NO_RECORD, type identityDetailsSchema, type identityQueueSchema, type MyTrust } from '@mavuno/shared';
import { and, asc, desc, eq, isNull, lt, ne, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { decrypt, encrypt, hmac, type Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { brokenConstraint, Refusal } from '../../lib/errors.ts';
import { findTrader, peopleIn } from '../accounts/index.ts';
import { readSettings } from '../admin/index.ts';
import { audit } from '../audit/index.ts';
import { ownFarms } from '../places/index.ts';
import { raiseFlag } from './flags.ts';
import { refreshTrust } from './level.ts';
import { recordsOf } from './records.ts';
import { identityChecks } from './tables.ts';

/** Saves an ID number for a person to check. The same number in another account is flagged, not refused (rule G1). */
export async function sendIdentity(db: Db, keys: Keys, userId: string, idNumber: string): Promise<void> {
  const idNumberHash = hmac(keys.identity, idNumber);
  await db
    .transaction(async (tx) => {
      // Two accounts with one number at the same moment must see each other.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('identity ' || ${idNumberHash.toString('hex')}::text, 0))`);
      const [added] = await tx.insert(identityChecks).values({ userId, idNumberHash, idNumberEncrypted: encrypt(keys.data, idNumber) }).returning({ id: identityChecks.id });
      await audit(tx, { actorId: userId, action: 'identity.sent', entityType: 'identity_check', entityId: added?.id ?? '', toStatus: 'pending' });
      const others = await tx
        .selectDistinct({ id: identityChecks.userId })
        .from(identityChecks)
        .where(and(eq(identityChecks.idNumberHash, idNumberHash), ne(identityChecks.userId, userId)));
      const { flag_days: days } = await readSettings(tx, 'flag_days');
      for (const other of others) await raiseFlag(tx, 'same_id', { userId, otherUserId: other.id, times: 1 }, days);
    })
    .catch((error: unknown) => {
      if (brokenConstraint(error) === 'identity_checks_one_open') throw new Refusal(409, 'already_sent');
      throw error;
    });
}

/** What waits for a check. No names and no numbers. */
export async function identityQueue(db: Db): Promise<z.infer<typeof identityQueueSchema>> {
  // The table is named in full: without it, both sides would mean the inner one.
  const sameId = sql<boolean>`EXISTS (
    SELECT FROM identity_checks other
    WHERE other.id_number_hash = identity_checks.id_number_hash AND other.user_id <> identity_checks.user_id)`;
  const rows = await db
    .select({ id: identityChecks.id, userId: identityChecks.userId, createdAt: identityChecks.createdAt, sameId })
    .from(identityChecks)
    .where(eq(identityChecks.status, 'pending'))
    .orderBy(asc(identityChecks.id))
    .limit(200);
  return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
}

/** The name and number to compare, for a reason that is written down (rule S5). */
export async function openIdentity(db: Db, keys: Keys, staffId: string, id: string, reason: string): Promise<z.infer<typeof identityDetailsSchema>> {
  return db.transaction(async (tx) => {
    const [check] = await tx.select().from(identityChecks).where(and(eq(identityChecks.id, id), eq(identityChecks.status, 'pending')));
    const person = check && (await peopleIn(tx, [check.userId])).get(check.userId);
    if (!check?.idNumberEncrypted || !person) throw new Refusal(404, 'not_found');
    await audit(tx, { actorId: staffId, action: 'identity.opened', entityType: 'identity_check', entityId: id, reason });
    return { name: person.name, idNumber: String(decrypt(keys.data, check.idNumberEncrypted)) };
  });
}

export async function checkIdentity(db: Db, staffId: string, id: string, passed: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    const status = passed ? 'passed' : 'failed';
    const [check] = await tx
      .update(identityChecks)
      .set({ status, checkedBy: staffId, checkedAt: sql`now()` })
      .where(and(eq(identityChecks.id, id), eq(identityChecks.status, 'pending')))
      .returning({ userId: identityChecks.userId });
    if (!check) throw new Refusal(409, 'already_decided');
    await audit(tx, { actorId: staffId, action: 'identity.checked', entityType: 'identity_check', entityId: id, fromStatus: 'pending', toStatus: status });
    await refreshTrust(tx, check.userId);
  });
}

/** Erases ID numbers some years after they were sent. Nobody loses a badge by it. Gives how many. */
export async function eraseOldIdentities(db: Db): Promise<number> {
  return db.transaction(async (tx) => {
    const { identity_years: years } = await readSettings(tx, 'identity_years');
    const isOld = lt(identityChecks.createdAt, sql`now() - make_interval(years => ${years})`);
    const erased = [
      ...(await tx.delete(identityChecks).where(and(isOld, eq(identityChecks.status, 'pending'))).returning({ id: identityChecks.id })),
      ...(await tx
        .update(identityChecks)
        .set({ idNumberEncrypted: null, idNumberHash: null, erasedAt: sql`now()` })
        .where(and(isOld, ne(identityChecks.status, 'pending'), isNull(identityChecks.erasedAt)))
        .returning({ id: identityChecks.id })),
    ];
    for (const { id } of erased) await audit(tx, { actorId: null, action: 'identity.erased', entityType: 'identity_check', entityId: id });
    return erased.length;
  });
}

/** How far someone is on the way to a badge. */
export async function myTrust(db: Db, userId: string): Promise<MyTrust> {
  const { trustLevel, roles } = await findTrader(db, userId);
  const [check] = await db.select({ status: identityChecks.status }).from(identityChecks).where(eq(identityChecks.userId, userId)).orderBy(desc(identityChecks.id)).limit(1);
  const needs = await readSettings(db, 'trusted_bookings', 'trusted_reliability_percent', 'identity_years');
  return {
    level: trustLevel,
    identity: check?.status ?? 'none',
    farmVerified: roles.includes('farmer') ? (await ownFarms(db, userId)).some((farm) => farm.verified) : null,
    record: (await recordsOf(db, [userId])).get(userId) ?? NO_RECORD,
    needs: { bookings: needs.trusted_bookings, percent: needs.trusted_reliability_percent },
    keepYears: needs.identity_years,
  };
}
