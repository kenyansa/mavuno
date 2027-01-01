import { expect, test } from 'vitest';
import { readConfig } from '../../config.ts';
import { testConfig } from '../../../test/app.ts';
import { africasTalkingMessages } from './africas-talking.ts';

const PHONE = '+254700000001';
/** Their answers, as in their documentation. */
const taken = (statusCode: number) => ({
  SMSMessageData: { Message: 'Sent to 1/1', Recipients: [{ statusCode, number: PHONE, status: 'In words', cost: 'KES 0.8000', messageId: 'ATXid_1' }] },
});

function provider(status: number, body: object | string) {
  const calls: { url: string; headers: Headers; body: Record<string, string> }[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const form = init?.body instanceof URLSearchParams ? init.body : new URLSearchParams();
    calls.push({ url: input instanceof Request ? input.url : String(input), headers: new Headers(init?.headers), body: Object.fromEntries(form) });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  };
  return { calls, send: () => africasTalkingMessages('key-1', fetcher).send({ phone: PHONE, text: 'Habari & karibu' }) };
}

test('sends to the sandbox only', async () => {
  const { calls, send } = provider(201, taken(101));
  expect(await send()).toBe('ATXid_1');
  expect(calls).toMatchObject([
    {
      url: 'https://api.sandbox.africastalking.com/version1/messaging',
      body: { username: 'sandbox', to: PHONE, message: 'Habari & karibu', bulkSMSMode: '1' },
    },
  ]);
  expect(calls[0]?.headers.get('apikey')).toBe('key-1');
  expect(await provider(201, taken(102)).send()).toBe('ATXid_1');
});

test('what was not taken is an error, without the number or the key', async () => {
  for (const [status, body] of [
    [401, 'The supplied authentication is invalid'],
    [201, taken(403)],
    [201, taken(406)],
    [201, { SMSMessageData: { Message: `InvalidSenderId ${PHONE}`, Recipients: [] } }],
    [200, '<html>'],
  ] as const) {
    const error = await provider(status, body).send().catch(String);
    expect(error).toMatch(/^Error: Africa's Talking/);
    expect(error).not.toMatch(/254|key-1/);
  }
});

test('each provider asks for its own settings only', () => {
  const env = { ...testConfig, PORT: '4200', DEMO: 'off' } as unknown as NodeJS.ProcessEnv;
  expect(readConfig(env)).toMatchObject({ SMS_PROVIDER: 'fake', MPESA_PROVIDER: 'fake' });
  expect(() => readConfig({ ...env, SMS_PROVIDER: 'africastalking' })).toThrow('AFRICASTALKING_API_KEY');
  expect(readConfig({ ...env, SMS_PROVIDER: 'africastalking', AFRICASTALKING_API_KEY: 'key-1' })).toMatchObject({ MPESA_PROVIDER: 'fake' });
  expect(() => readConfig({ ...env, SMS_PROVIDER: 'other' })).toThrow('SMS_PROVIDER');
  expect(() => readConfig({ ...env, MPESA_PROVIDER: 'daraja' })).toThrow('DARAJA_CONSUMER_KEY');
});
