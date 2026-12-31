import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { queueMessage, type Messages, type Template } from '../notifications/index.ts';
import { contactOf } from './contact.ts';

const DAY = 24 * 60;

/** Queues an SMS in this transaction. Someone who has deleted their account gets none. */
export async function tell<Name extends Template>(
  tx: Db,
  keys: Keys,
  userId: string,
  template: Name,
  /** What it is about, such as the ID of an order. The same message about the same thing goes out once. */
  about: string,
  params: Messages[Name]['params'],
  secret: Messages[Name]['secret'],
): Promise<void> {
  const contact = await contactOf(tx, userId);
  if (!contact) return;
  await queueMessage(tx, keys, {
    userId, ...contact, eventKey: `${template}:${about}`, template, params, secret, usefulForMinutes: DAY,
  });
}
