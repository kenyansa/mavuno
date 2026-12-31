import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { PaymentProvider, Transfer } from './provider.ts';

interface Taken extends Transfer {
  reference: string;
  receipt: string;
  at: number;
}

/**
 * For development and demos: no phone rings and no money moves. Everything succeeds after a few seconds,
 * except for a phone number that ends in 0000, whose owner always says no.
 */
export function fakePaymentProvider(file: string, seconds = 3): PaymentProvider {
  // Kept in a file, so that a restart forgets nothing, just as M-Pesa would not.
  const lines = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
  const taken = new Map(lines.map((line) => JSON.parse(line) as Taken).map((one) => [one.ourReference, one]));
  const end = (one: Taken) => one.at + seconds * 1000;
  const isRefused = (one: Taken) => one.phone.endsWith('0000');
  return {
    send: async (transfer) => {
      const before = taken.get(transfer.ourReference);
      if (before) return before.reference;
      const one: Taken = {
        ...transfer,
        reference: `fake-${crypto.randomUUID()}`,
        receipt: `TEST${crypto.randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase()}`,
        at: Date.now(),
      };
      mkdirSync(dirname(file), { recursive: true });
      appendFileSync(file, `${JSON.stringify(one)}\n`, { mode: 0o600 });
      taken.set(one.ourReference, one);
      return one.reference;
    },
    find: async ({ ourReference }) => {
      const one = taken.get(ourReference);
      if (!one) return { state: 'unknown' };
      if (Date.now() < end(one)) return { state: 'pending' };
      if (isRefused(one)) return { state: 'failed' };
      return { state: 'succeeded', receipt: one.receipt, amountCents: one.amountCents };
    },
    moved: async (from, to) =>
      [...taken.values()]
        .filter((one) => !isRefused(one) && end(one) <= Date.now() && end(one) >= from.getTime() && end(one) < to.getTime())
        .map((one) => ({ ourReference: one.ourReference, receipt: one.receipt, amountCents: one.amountCents, at: new Date(end(one)) })),
  };
}
