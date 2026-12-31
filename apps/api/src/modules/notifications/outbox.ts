import type { Language } from '@mavuno/shared';
import { and, eq, sql } from 'drizzle-orm';
import { decrypt, encrypt, type Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { readSettings } from '../admin/index.ts';
import type { MessageProvider } from './provider.ts';
import { messagesOut } from './tables.ts';
import { templates, type Messages, type Template } from './templates.ts';

interface NewMessage<Name extends Template> {
  userId: string | null;
  phone: string;
  /** Names what happened. The same event never sends two messages. */
  eventKey: string;
  template: Name;
  language: Language;
  params: Messages[Name]['params'];
  secret: Messages[Name]['secret'];
  /** Do not send it after this many minutes. */
  usefulForMinutes: number;
}

/** Saves an SMS to be sent. Call it with the same transaction as the change that caused it. */
export async function queueMessage<Name extends Template>(tx: Db, keys: Keys, message: NewMessage<Name>): Promise<void> {
  await tx.execute(sql`
    INSERT INTO messages_out (user_id, phone, event_key, template, language, params, secret_params_encrypted, expires_at)
    VALUES (${message.userId}, ${message.phone}, ${message.eventKey}, ${message.template}, ${message.language},
            ${JSON.stringify(message.params)}, ${message.secret && encrypt(keys.data, message.secret)},
            now() + make_interval(mins => ${message.usefulForMinutes}))
    ON CONFLICT (event_key) DO NOTHING`);
}

/** Sends what is waiting, a few at a time. Several workers may run this at once. Gives how many it took. */
export async function deliverMessages(
  db: Db,
  keys: Keys,
  provider: MessageProvider,
  onFailure: (id: string, error: unknown) => void,
): Promise<number> {
  const { message_tries: maxTries } = await readSettings(db, 'message_tries');
  // "sending" is taken again after 2 minutes: the worker that had it must have stopped. A rare second
  // SMS is better than none.
  const taken = await db
    .update(messagesOut)
    .set({
      status: 'sending',
      attempts: sql`${messagesOut.attempts} + 1`,
      nextAttemptAt: sql`now() + interval '2 minutes'`,
    })
    .where(
      sql`${messagesOut.id} IN (
        SELECT id FROM messages_out
        WHERE status IN ('queued', 'sending') AND next_attempt_at <= now()
        ORDER BY next_attempt_at LIMIT 10
        FOR UPDATE SKIP LOCKED)`,
    )
    .returning();

  // Postgres gives them back in any order. IDs grow with time, so this sends the oldest first.
  const oldestFirst = taken.toSorted((a, b) => (a.id < b.id ? -1 : 1));
  await Promise.all(
    oldestFirst.map(async (message) => {
      // Only if nobody else has taken it since.
      const finish = (change: Partial<typeof messagesOut.$inferInsert> | { nextAttemptAt: unknown }) =>
        db
          .update(messagesOut)
          .set(change as Partial<typeof messagesOut.$inferInsert>)
          .where(
            and(eq(messagesOut.id, message.id), eq(messagesOut.status, 'sending'), eq(messagesOut.attempts, message.attempts)),
          );
      const giveUp = () => finish({ status: 'failed', secretParams: null });

      const tooLate = message.expiresAt !== null && message.expiresAt <= new Date();
      if (tooLate || message.attempts > maxTries || !message.phone) return giveUp();
      try {
        const reference = await provider.send({ phone: message.phone, text: write(keys, message) });
        await finish({ status: 'sent', providerReference: reference, secretParams: null });
      } catch (error) {
        onFailure(message.id, error);
        if (message.attempts >= maxTries) return giveUp();
        await finish({ status: 'queued', nextAttemptAt: sql`now() + make_interval(secs => ${5 * 2 ** message.attempts})` });
      }
    }),
  );
  return taken.length;
}

function write(keys: Keys, message: typeof messagesOut.$inferSelect): string {
  // The values were checked against this template by TypeScript when the message was queued.
  const writer = templates[message.template as Template][message.language] as (values: object) => string;
  const secret = message.secretParams ? decrypt(keys.data, message.secretParams) : {};
  return writer({ ...message.params, ...(secret as object) });
}

/** Forgets the phone numbers of old messages. */
export async function cleanUpMessages(db: Db): Promise<void> {
  await db.execute(sql`
    UPDATE messages_out SET phone = NULL
    WHERE phone IS NOT NULL AND status IN ('sent', 'failed') AND created_at < now() - interval '30 days'`);
}
