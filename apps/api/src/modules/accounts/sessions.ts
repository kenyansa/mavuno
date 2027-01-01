import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { sha256 } from '../../lib/crypto.ts';
import type { SignedInUser } from '../../lib/access.ts';
import type { Db } from '../../lib/db.ts';
import { readSettings } from '../admin/index.ts';

export interface NewSession {
  token: string;
  /** How long the cookie should last. */
  seconds: number;
}

/** Signs a user in, and gives the secret for their cookie. Only its hash is saved. */
export async function startSession(tx: Db, userId: string, kind: 'trader' | 'staff'): Promise<NewSession> {
  const settings = await readSettings(tx, 'session_days', 'staff_session_hours');
  // Staff see other people's details, so a computer they forgot to sign out of matters more.
  const hours = kind === 'staff' ? settings.staff_session_hours : settings.session_days * 24;
  const token = randomBytes(32).toString('base64url');
  await tx.execute(sql`
    INSERT INTO sessions (user_id, token_hash, expires_at)
    VALUES (${userId}, ${sha256(token)}, now() + make_interval(hours => ${hours}))`);
  return { token, seconds: hours * 3600 };
}

/** Whether an account may be used now. A suspension ends by itself at its time. */
export const mayUseAccount = sql`(users.status IN ('active', 'limited') OR (users.status = 'suspended' AND users.status_until <= now()))`;

/** A trader who is suspended or banned can still see why, appeal, and finish what was begun. */
export const maySignIn = sql`(${mayUseAccount} OR (users.status <> 'deleted'
  AND NOT EXISTS (SELECT FROM user_roles WHERE user_id = users.id AND role IN ('agent', 'support', 'admin'))))`;
/** How an account stands now. A limit that is over has ended, also before the timer has tidied it up. */
const standingNow = sql`CASE WHEN users.status_until <= now() THEN 'active' ELSE users.status END`;

/** Who someone is, also while they are suspended: each route says whether it is open to them then. Staff who are suspended are nobody. */
export async function findSession(db: Db, token: string): Promise<SignedInUser | null> {
  const { rows } = await db.execute<SignedInUser & Record<string, unknown>>(sql`
    SELECT sessions.id AS "sessionId", users.id, users.name, users.business_name AS "businessName",
           users.language, users.ward_id AS "wardId", ${standingNow} AS standing,
           ARRAY(SELECT role FROM user_roles WHERE user_id = users.id ORDER BY role) AS roles
    FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ${sha256(token)}
      AND sessions.revoked_at IS NULL AND sessions.expires_at > now()
      AND ${maySignIn}`);
  return rows[0] ?? null;
}

export async function endSession(db: Db, sessionId: string): Promise<void> {
  await db.execute(sql`UPDATE sessions SET revoked_at = now() WHERE id = ${sessionId} AND revoked_at IS NULL`);
}

/** Deletes codes more than a day old, and sessions that ended long ago. */
export async function cleanUpSignIn(db: Db): Promise<void> {
  await db.execute(sql`DELETE FROM sign_in_codes WHERE created_at < now() - interval '1 day'`);
  await db.execute(sql`
    DELETE FROM sessions
    WHERE expires_at < now() - interval '30 days' OR revoked_at < now() - interval '30 days'`);
}
