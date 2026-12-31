import { expect, test } from 'vitest';
import { darajaPayments } from './daraja.ts';
import { NotSent, type Transfer } from './provider.ts';

/** Daraja's answers, as the sandbox really gives them. An Error is a lost connection. */
type Reply = { status?: number; body: object | string } | Error;
const accepted = {
  body: { MerchantRequestID: '0c0f-429c', CheckoutRequestID: 'ws_CO_1', ResponseCode: '0', ResponseDescription: 'Success. Request accepted for processing' },
};
const ended = (ResultCode: string | number) => ({ body: { ResponseCode: '0', CheckoutRequestID: 'ws_CO_1', ResultCode, ResultDesc: 'In words' } });
const refused = (status: number, errorCode: string) => ({ status, body: { requestId: '1', errorCode, errorMessage: 'In words' } });

function daraja(replies: Reply[], signIn: Reply = { body: { access_token: 'token-1', expires_in: '3599' } }) {
  const calls: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const isSignIn = url.includes('/oauth/');
    calls.push({ url, headers: new Headers(init?.headers), body: typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {} });
    const reply = isSignIn ? signIn : replies.shift();
    if (!reply) throw new Error('One call too many');
    if (reply instanceof Error) throw reply;
    return new Response(typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body), { status: reply.status ?? 200 });
  };
  const provider = darajaPayments(
    {
      consumerKey: 'key', consumerSecret: 'secret', shortcode: '174379', passkey: 'pass', testPhone: '254708374149',
      callbackUrl: (reference) => `https://mavuno.example/${reference}`,
    },
    fetcher,
  );
  return { provider, calls };
}
const payment: Transfer = { kind: 'payment', ourReference: 'MVP-1', phone: '+254711111111', amountCents: 156_000 };
const find = (reply: Reply) => daraja([reply]).provider.find({ ...payment, providerReference: 'ws_CO_1' });

test('asks the test phone for one shilling, and nobody else', async () => {
  const { provider, calls } = daraja([accepted, accepted]);
  expect(await provider.send(payment)).toBe('ws_CO_1');
  const [signIn, push] = calls;
  expect(signIn?.headers.get('authorization')).toBe(`Basic ${Buffer.from('key:secret').toString('base64')}`);
  expect(push?.url).toBe('https://sandbox.safaricom.co.ke/mpesa/stkpush/v1/processrequest');
  expect(push?.headers.get('authorization')).toBe('Bearer token-1');
  expect(push?.body).toMatchObject({ Amount: 1, PartyA: '254708374149', PhoneNumber: '254708374149', CallBackURL: 'https://mavuno.example/MVP-1' });
  expect(JSON.stringify(calls)).not.toContain('711111111');
  const { Timestamp: time, Password: password } = push?.body as { Timestamp: string; Password: string };
  expect(time).toMatch(/^20\d{12}$/);
  expect(Buffer.from(password, 'base64').toString()).toBe(`174379pass${time}`);
  // One sign-in is enough for an hour.
  await provider.send(payment);
  expect(calls).toHaveLength(3);
});

/** As "fetch" reports it. */
const failed = (cause: Error) => new TypeError('fetch failed', { cause });
const system = (code: string, syscall: string) => Object.assign(new Error(code), { code, syscall });

test.each<[string, Reply]>([
  ['no address answers', failed(new AggregateError([system('ETIMEDOUT', 'connect'), system('ENETUNREACH', 'connect')]))],
  ['the server is not found', failed(system('ENOTFOUND', 'getaddrinfo'))],
  ['the phone is busy', refused(500, '500.001.1001')],
  ['Daraja is busy', refused(500, '500.003.02')],
  ['a wrong request', refused(400, '400.002.02')],
])('says that nothing was sent: %s', async (_name, reply) => {
  await expect(daraja([reply]).provider.send(payment)).rejects.toThrow(NotSent);
});

test('says that nothing was sent when the keys are refused', async () => {
  const { provider, calls } = daraja([], { status: 400, body: {} });
  await expect(provider.send(payment)).rejects.toThrow(NotSent);
  expect(calls).toHaveLength(1);
});

test.each<[string, Reply]>([
  ['no answer in time', new DOMException('Timed out', 'TimeoutError')],
  ['a connection that breaks', failed(system('ECONNRESET', 'read'))],
  ['an error of the server', refused(500, '500.003.1001')],
  ['an answer that is not JSON', { status: 502, body: '<html>Bad gateway</html>' }],
  ['an answer without a reference', { body: { ResponseCode: '0' } }],
])('does not claim to know: %s', async (_name, reply) => {
  const error: unknown = await daraja([reply]).provider.send(payment).catch((one: unknown) => one);
  expect(error).toBeInstanceOf(Error);
  expect(error).not.toBeInstanceOf(NotSent);
});

test('reads how a payment went', async () => {
  expect(await find(ended('0'))).toEqual({ state: 'succeeded', receipt: null, amountCents: 156_000 });
  expect(await find(ended('4999'))).toEqual({ state: 'pending' });
  for (const code of ['1', '1032', '1037', 2001]) expect(await find(ended(code))).toEqual({ state: 'failed' });
});

test('an answer that it does not know decides nothing', async () => {
  for (const reply of [ended('31337'), refused(500, '500.001.1001'), { status: 503, body: 'Down' }, new Error('Timed out')]) {
    await expect(find(reply)).rejects.toThrow(Error);
  }
});

test('without M-Pesa\'s reference it waits, and does not ask the buyer again', async () => {
  const { provider, calls } = daraja([]);
  expect(await provider.find({ ...payment, providerReference: null })).toEqual({ state: 'pending' });
  expect(calls).toEqual([]);
});
