import { sql } from 'drizzle-orm';
import { decrypt, encrypt, type Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { matchTotp, newTotpSecret, totpUri } from '../../lib/totp.ts';
import { readSettings } from '../admin/index.ts';

const seal = (keys: Keys, secret: Buffer) => encrypt(keys.data, secret.toString('base64'));
const open = (keys: Keys, sealed: Buffer) => Buffer.from(String(decrypt(keys.data, sealed)), 'base64');

/**
 * Gets ready for a code from the app. Gives the address to scan if the app is not set up yet: a new
 * secret each time, until the first correct code confirms it. After that it is never shown again.
 */
export async function askForAuthenticator(tx: Db, keys: Keys, user: { id: string; name: string }): Promise<string | null> {
  const secret = newTotpSecret();
  const { rows } = await tx.execute<{ is_new: boolean }>(sql`
    INSERT INTO staff_authenticators AS saved (user_id, secret_encrypted)
    VALUES (${user.id}, ${seal(keys, secret)})
    ON CONFLICT (user_id) DO UPDATE SET
      tries = 0,
      secret_encrypted = CASE WHEN saved.confirmed_at IS NULL THEN excluded.secret_encrypted ELSE saved.secret_encrypted END
    RETURNING confirmed_at IS NULL AS is_new`);
  return rows[0]?.is_new ? totpUri(secret, user.name) : null;
}

/** Checks a code from the app. The try is saved before comparing, and a code never works twice. */
export async function checkAuthenticator(db: Db, keys: Keys, userId: string, code: string): Promise<void> {
  const { sign_in_code_tries: tries } = await readSettings(db, 'sign_in_code_tries');
  const { rows } = await db.execute<{ secret_encrypted: Buffer }>(sql`
    UPDATE staff_authenticators SET tries = tries + 1
    WHERE user_id = ${userId} AND tries < ${tries}
    RETURNING secret_encrypted`);
  if (!rows[0]) throw new Refusal(403, 'authenticator_expired');
  const step = matchTotp(open(keys, rows[0].secret_encrypted), code);
  if (step === null) throw new Refusal(400, 'authenticator_wrong');
  const used = await db.execute(sql`
    UPDATE staff_authenticators SET last_step = ${step}, confirmed_at = coalesce(confirmed_at, now())
    WHERE user_id = ${userId} AND (last_step IS NULL OR last_step < ${step})`);
  if (!used.rowCount) throw new Refusal(400, 'authenticator_wrong');
}
