import { randomInt } from 'node:crypto';
import type { Language } from '@mavuno/shared';
import { and, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import { hmac, same, type Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { readSettings } from '../admin/index.ts';
import { queueMessage } from '../notifications/index.ts';
import { signInCodes } from './tables.ts';

const hashCode = (keys: Keys, phone: string, code: string) => hmac(keys.codes, `${phone} ${code}`);

/** Sends a code. Says nothing about whether the number has an account. */
export async function sendCode(db: Db, keys: Keys, request: { phone: string; ip: string; language: Language }): Promise<void> {
  const { phone, language } = request;
  // One home connection has billions of IPv6 addresses, but they share their first 64 bits.
  const address = request.ip.includes(':') ? sql`network(set_masklen(${request.ip}::inet, 64))::inet` : sql`${request.ip}::inet`;
  const limits = await readSettings(
    db,
    'sign_in_code_minutes',
    'sign_in_codes_per_phone_per_hour',
    'sign_in_codes_per_address_per_hour',
  );
  const code = randomInt(1_000_000).toString().padStart(6, '0');

  await db.transaction(async (tx) => {
    // Requests for one number wait for each other, or many at once would all pass the limit.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${phone}, 0))`);
    const { rows } = await tx.execute<{ by_phone: number; by_address: number }>(sql`
      SELECT
        (SELECT count(*)::int FROM sign_in_codes
          WHERE phone = ${phone} AND created_at > now() - interval '1 hour') AS by_phone,
        (SELECT count(*)::int FROM sign_in_codes
          WHERE ip = ${address} AND created_at > now() - interval '1 hour') AS by_address`);
    const recent = rows[0];
    if (
      !recent ||
      recent.by_phone >= limits.sign_in_codes_per_phone_per_hour ||
      recent.by_address >= limits.sign_in_codes_per_address_per_hour
    ) {
      throw new Refusal(429, 'too_many_codes');
    }
    const saved = await tx.execute<{ id: string }>(sql`
      INSERT INTO sign_in_codes (phone, code_hash, ip, expires_at)
      VALUES (${phone}, ${hashCode(keys, phone, code)}, ${address},
              now() + make_interval(mins => ${limits.sign_in_code_minutes}))
      RETURNING id`);
    await queueMessage(tx, keys, {
      userId: null,
      phone,
      eventKey: `sign_in_code:${saved.rows[0]?.id ?? ''}`,
      template: 'sign_in_code',
      language,
      params: { minutes: limits.sign_in_code_minutes },
      secret: { code },
      usefulForMinutes: limits.sign_in_code_minutes,
    });
  });
}

/**
 * Checks a code against the newest one sent to this number, and gives its ID. The try is counted, and
 * saved, before comparing, so that many guesses at once cannot share one try.
 */
export async function checkCode(db: Db, keys: Keys, phone: string, code: string): Promise<string> {
  const { sign_in_code_tries: tries } = await readSettings(db, 'sign_in_code_tries');
  const [counted] = await db
    .update(signInCodes)
    .set({ attempts: sql`${signInCodes.attempts} + 1` })
    .where(
      and(
        sql`${signInCodes.id} = (SELECT id FROM sign_in_codes WHERE phone = ${phone} ORDER BY created_at DESC LIMIT 1)`,
        isNull(signInCodes.usedAt),
        gt(signInCodes.expiresAt, sql`now()`),
        lt(signInCodes.attempts, tries),
      ),
    )
    .returning({ id: signInCodes.id, codeHash: signInCodes.codeHash });
  if (!counted) throw new Refusal(400, 'code_expired');
  if (!same(counted.codeHash, hashCode(keys, phone, code))) throw new Refusal(400, 'code_wrong');
  return counted.id;
}

/** Marks a code as used. Of two requests with the same right code, only one gets through. */
export async function useCode(tx: Db, id: string): Promise<void> {
  const used = await tx
    .update(signInCodes)
    .set({ usedAt: sql`now()` })
    .where(and(eq(signInCodes.id, id), isNull(signInCodes.usedAt)))
    .returning({ id: signInCodes.id });
  if (!used.length) throw new Refusal(400, 'code_expired');
}
