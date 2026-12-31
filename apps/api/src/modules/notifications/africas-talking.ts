import { z } from 'zod';
import type { MessageProvider } from './provider.ts';

// Only the sandbox, which shows messages in its simulator. The numbers of our accounts are made up, so
// a real SMS could reach someone who has never heard of us.
const ADDRESS = 'https://api.sandbox.africastalking.com/version1/messaging';
const USERNAME = 'sandbox';
/** Much shorter than the time after which the worker takes a message again. */
const TIMEOUT_MS = 15_000;

const answerSchema = z.object({
  SMSMessageData: z.object({
    Recipients: z.array(z.object({ statusCode: z.coerce.number(), messageId: z.string() })),
  }),
});
/** Processed, sent or queued. */
const ACCEPTED = new Set([100, 101, 102]);

export function africasTalkingMessages(apiKey: string, fetcher: typeof fetch = fetch): MessageProvider {
  return {
    async send({ phone, text }) {
      const response = await fetcher(ADDRESS, {
        method: 'POST',
        headers: { apiKey, accept: 'application/json' },
        body: new URLSearchParams({ username: USERNAME, to: phone, message: text, bulkSMSMode: '1' }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      // Errors are logged, so they say nothing of what was sent: the answer repeats the number.
      if (!response.ok) throw new Error(`Africa's Talking refused the request (${response.status})`);
      const answer = answerSchema.safeParse(await response.json().catch(() => null));
      const recipient = answer.data?.SMSMessageData.Recipients[0];
      if (!recipient) throw new Error("Africa's Talking took no message");
      if (!ACCEPTED.has(recipient.statusCode)) throw new Error(`Africa's Talking did not take the message (${recipient.statusCode})`);
      return recipient.messageId;
    },
  };
}
