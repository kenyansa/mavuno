import { z } from 'zod';
import { NotSent, type Finding, type PaymentProvider, type Transfer } from './provider.ts';

// Only the sandbox. Real money has to wait for the list in section 14 of the plan.
const HOST = 'https://sandbox.safaricom.co.ke';
/** Shorter than the time after which the worker gives up waiting. */
const TIMEOUT_MS = 15_000;

export interface DarajaSettings {
  consumerKey: string;
  consumerSecret: string;
  shortcode: string;
  passkey: string;
  /**
   * The only phone that is ever asked. The numbers of our accounts are made up, so they may belong to
   * someone who has never heard of us.
   */
  testPhone: string;
  /** Where M-Pesa reports the end of a payment. */
  callbackUrl: (ourReference: string) => string;
}

const tokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.coerce.number() });
const refusalSchema = z.object({ errorCode: z.string(), errorMessage: z.string().optional() });
const pushSchema = z.object({ ResponseCode: z.coerce.string(), CheckoutRequestID: z.string().min(1) });
const statusSchema = z.object({ ResultCode: z.coerce.string() });

/** Said before anything was sent to a phone: no access, too busy, or another prompt is open there. */
const NEVER_SENT = new Set(['500.001.1001', '500.003.02', '500.003.03']);
const STILL_WAITING = new Set(['4999']);
/** Too little money, over a limit, expired, cancelled, no answer, a wrong PIN, and so on. */
const FAILED = new Set(['1', '2', '3', '4', '8', '17', '1019', '1025', '1032', '1037', '2001', '2028', '8006', 'SFC_IC0003']);

/** The time in Kenya as "20270101093000". */
const stamp = (now: Date): string => new Date(now.getTime() + 3 * 3_600_000).toISOString().replaceAll(/\D/g, '').slice(0, 14);

const NO_CONNECTION = new Set(['ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT']);
/** Whether the connection was never made. After that, the request may have arrived even if the answer did not. */
function neverConnected(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error instanceof AggregateError) return error.errors.length > 0 && error.errors.every(neverConnected);
  const { code, syscall } = error as NodeJS.ErrnoException;
  return syscall === 'connect' || (code !== undefined && NO_CONNECTION.has(code)) || neverConnected(error.cause);
}

/** Asks buyers to pay, through Safaricom's Daraja. Payouts and refunds are not in it. */
export function darajaPayments(settings: DarajaSettings, fetcher: typeof fetch = fetch): Pick<PaymentProvider, 'send' | 'find'> {
  let token: { value: string; until: number } | null = null;

  async function signIn(): Promise<string> {
    if (token && Date.now() < token.until) return token.value;
    const key = Buffer.from(`${settings.consumerKey}:${settings.consumerSecret}`).toString('base64');
    const response = await fetcher(`${HOST}/oauth/v1/generate?grant_type=client_credentials`, {
      headers: { authorization: `Basic ${key}` },
      signal: AbortSignal.timeout(TIMEOUT_MS / 2),
    });
    if (!response.ok) throw new Error(`Daraja refused the keys (${response.status})`);
    const { access_token: value, expires_in: seconds } = tokenSchema.parse(await response.json());
    token = { value, until: Date.now() + (seconds - 300) * 1000 };
    return value;
  }

  async function post(path: string, access: string, body: object): Promise<{ status: number; answer: unknown }> {
    const response = await fetcher(HOST + path, {
      method: 'POST',
      headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS / 2),
    });
    if (response.status === 401 || response.status === 404) token = null;
    return { status: response.status, answer: await response.json().catch(() => null) };
  }

  function signature() {
    const { shortcode, passkey } = settings;
    const now = stamp(new Date());
    return { BusinessShortCode: shortcode, Password: Buffer.from(shortcode + passkey + now).toString('base64'), Timestamp: now };
  }

  return {
    async send({ kind, ourReference }: Transfer): Promise<string> {
      if (kind !== 'payment') throw new Error('Daraja is used for payments only');
      const access = await signIn().catch((error: unknown) => {
        throw new NotSent('Could not sign in to Daraja', { cause: error });
      });
      const { status, answer } = await post('/mpesa/stkpush/v1/processrequest', access, {
        ...signature(),
        TransactionType: 'CustomerPayBillOnline',
        // One shilling, whatever the order costs: whoever holds the test phone should not pay a deposit.
        Amount: 1,
        PartyA: settings.testPhone,
        PhoneNumber: settings.testPhone,
        PartyB: settings.shortcode,
        CallBackURL: settings.callbackUrl(ourReference),
        AccountReference: 'Mavuno',
        TransactionDesc: 'Deposit',
      }).catch((error: unknown) => {
        throw neverConnected(error) ? new NotSent('Could not reach Daraja', { cause: error }) : error;
      });
      const accepted = pushSchema.safeParse(answer);
      if (accepted.success && accepted.data.ResponseCode === '0') return accepted.data.CheckoutRequestID;
      const refusal = refusalSchema.safeParse(answer).data;
      const message = `Daraja did not take the payment: ${refusal?.errorCode ?? status} ${refusal?.errorMessage ?? ''}`;
      if (refusal && (status < 500 || NEVER_SENT.has(refusal.errorCode))) throw new NotSent(message);
      // Anything else may have reached the phone.
      throw new Error(message);
    },

    async find({ providerReference, amountCents }): Promise<Finding> {
      // Our request was lost, or only its answer. Asking again could make someone pay twice, so we wait for
      // the callback, which brings M-Pesa's reference.
      if (!providerReference) return { state: 'pending' };
      const { status, answer } = await post('/mpesa/stkpushquery/v1/query', await signIn(), {
        ...signature(),
        CheckoutRequestID: providerReference,
      });
      const code = statusSchema.safeParse(answer).data?.ResultCode;
      // The buyer cannot change the amount of a prompt, so what was paid is what we asked for.
      if (code === '0') return { state: 'succeeded', receipt: null, amountCents };
      if (code && STILL_WAITING.has(code)) return { state: 'pending' };
      if (code && FAILED.has(code)) return { state: 'failed' };
      // A code that we do not know decides nothing.
      const refusal = refusalSchema.safeParse(answer).data;
      throw new Error(`Daraja did not say how the payment went: ${code ?? refusal?.errorCode ?? status} ${refusal?.errorMessage ?? ''}`);
    },
  };
}
