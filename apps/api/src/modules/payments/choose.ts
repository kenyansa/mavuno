import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import type { Config } from '../../config.ts';
import type { Keys } from '../../lib/crypto.ts';
import { callbackSecret } from './callbacks.ts';
import { darajaPayments } from './daraja.ts';
import { fakePaymentProvider } from './fake.ts';
import type { PaymentProvider } from './provider.ts';

/** The fake, or Daraja for what buyers pay with the fake for everything that we send. */
export function choosePaymentProvider(config: Config, keys: Keys): PaymentProvider {
  const fake = fakePaymentProvider(config.FAKE_MPESA_FILE);
  if (config.MPESA_PROVIDER === 'fake') return fake;
  const site = config.PUBLIC_URL;
  // Node tries each address of a server for a quarter of a second, which is short for a server far away.
  setDefaultAutoSelectFamilyAttemptTimeout(3000);
  const real = darajaPayments({
    consumerKey: config.DARAJA_CONSUMER_KEY,
    consumerSecret: config.DARAJA_CONSUMER_SECRET,
    shortcode: config.DARAJA_SHORTCODE,
    passkey: config.DARAJA_PASSKEY,
    testPhone: config.DARAJA_TEST_PHONE,
    // Daraja wants an address even when we have none. ".invalid" can never belong to anyone.
    callbackUrl: (reference) =>
      site ? new URL(`/api/mpesa/callbacks/${callbackSecret(keys)}/${reference}`, site).href : 'https://mavuno.invalid/none',
  });
  return {
    send: (transfer) => (transfer.kind === 'payment' ? real : fake).send(transfer),
    find: (transfer) => (transfer.kind === 'payment' ? real : fake).find(transfer),
    // Safaricom gives a list of what has moved only to live accounts.
    moved: async () => null,
  };
}
