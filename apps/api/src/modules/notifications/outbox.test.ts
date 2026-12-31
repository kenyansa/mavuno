import { expect, test } from 'vitest';
import { testKeys } from '../../../test/app.ts';
import { testDatabase } from '../../../test/database.ts';
import { cleanUpMessages, deliverMessages, queueMessage, type MessageProvider } from './index.ts';

const { db, owner } = await testDatabase();

const message = (eventKey: string) => ({
  userId: null,
  phone: '+254700000001',
  eventKey,
  template: 'sign_in_code' as const,
  language: 'en' as const,
  params: { minutes: 5 },
  secret: { code: '123456' },
  usefulForMinutes: 5,
});
const deliver = (provider: MessageProvider) => deliverMessages(db, testKeys, provider, () => undefined);
const working: MessageProvider = { send: async () => crypto.randomUUID() };
const down: MessageProvider = { send: () => Promise.reject(new Error('The provider is down')) };

async function row(eventKey: string) {
  const { rows } = await owner.query<{ status: string; attempts: number; secret: Buffer | null; phone: string | null }>(
    `SELECT status, attempts, secret_params_encrypted AS secret, phone FROM messages_out WHERE event_key = $1`,
    [eventKey],
  );
  return rows[0];
}

test('a change that is undone sends nothing', async () => {
  await expect(
    db.transaction(async (tx) => {
      await queueMessage(tx, testKeys, message('undone'));
      throw new Error('Something later failed');
    }),
  ).rejects.toThrow('Something later failed');
  expect(await row('undone')).toBeUndefined();
});

test('the same event sends one SMS, however many workers there are', async () => {
  await queueMessage(db, testKeys, message('once'));
  await queueMessage(db, testKeys, message('once'));
  const sent: string[] = [];
  const provider: MessageProvider = {
    send: async (sms) => {
      sent.push(sms.text);
      return 'reference-1';
    },
  };
  await Promise.all([1, 2, 3, 4].map(() => deliver(provider)));
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain('123456');
  expect(await row('once')).toMatchObject({ status: 'sent', attempts: 1, secret: null });
});

test('what happened first is told first', async () => {
  for (const code of ['1', '2', '3']) await queueMessage(db, testKeys, { ...message(`order-${code}`), secret: { code: `00000${code}` } });
  // The newest has waited longest for its turn, so Postgres finds it first.
  await owner.query(`UPDATE messages_out SET next_attempt_at = now() - right(event_key, 1)::int * interval '1 minute' WHERE event_key LIKE 'order-%'`);
  const sent: (string | undefined)[] = [];
  await deliver({
    send: async (sms) => {
      sent.push(/\d{6}/.exec(sms.text)?.[0]);
      return crypto.randomUUID();
    },
  });
  expect(sent).toEqual(['000001', '000002', '000003']);
});

test('a failure is tried again later, and given up after five tries', async () => {
  await queueMessage(db, testKeys, message('failing'));
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    await deliver(down);
    expect(await row('failing')).toMatchObject({ status: attempt < 5 ? 'queued' : 'failed', attempts: attempt });
    // It waits first: asking again at once does nothing.
    expect(await deliver(down)).toBe(0);
    await owner.query(`UPDATE messages_out SET next_attempt_at = now() WHERE event_key = 'failing'`);
  }
  expect(await row('failing')).toMatchObject({ secret: null });
});

test('a code that is no longer useful is not sent', async () => {
  await queueMessage(db, testKeys, message('late'));
  await owner.query(`UPDATE messages_out SET expires_at = now() WHERE event_key = 'late'`);
  await deliver(working);
  expect(await row('late')).toMatchObject({ status: 'failed', secret: null });
});

test('a message is picked up again if its worker stopped', async () => {
  await queueMessage(db, testKeys, message('stuck'));
  await owner.query(`
    UPDATE messages_out SET status = 'sending', attempts = 1, next_attempt_at = now() - interval '1 second'
    WHERE event_key = 'stuck'`);
  await deliver(working);
  expect(await row('stuck')).toMatchObject({ status: 'sent', attempts: 2 });
});

test('phone numbers are forgotten after 30 days', async () => {
  await queueMessage(db, testKeys, message('old'));
  await deliver(working);
  await cleanUpMessages(db);
  expect(await row('old')).toMatchObject({ phone: '+254700000001' });
  await owner.query(`UPDATE messages_out SET created_at = now() - interval '31 days' WHERE event_key = 'old'`);
  await cleanUpMessages(db);
  expect(await row('old')).toMatchObject({ phone: null });
});
