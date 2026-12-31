import { expect, test } from 'vitest';
import { matchTotp, totpCode, totpUri } from './totp.ts';

// The secret and codes published in RFC 6238, cut to 6 digits.
const secret = Buffer.from('12345678901234567890');

test.each([
  [59, '287082'],
  [1111111109, '081804'],
  [2000000000, '279037'],
])('at %i seconds the code is %s', (seconds, code) => {
  expect(totpCode(secret, Math.floor(seconds / 30))).toBe(code);
  expect(matchTotp(secret, code, seconds * 1000)).toBe(Math.floor(seconds / 30));
});

test('a code works 30 seconds early or late, and no more', () => {
  const at = (seconds: number) => matchTotp(secret, '081804', (1111111109 + seconds) * 1000);
  expect([at(-30), at(30)]).toEqual([37037036, 37037036]);
  expect([at(-60), at(61)]).toEqual([null, null]);
});

test('the address for the app holds the name, and the secret in base 32', () => {
  const uri = new URL(totpUri(secret, 'Amina Mfano'));
  expect(uri.pathname).toContain('Mavuno:Amina%20Mfano');
  // 20 bytes are 32 letters of 5 bits each. The first is 00110, which is G.
  expect(uri.searchParams.get('secret')).toMatch(/^G[A-Z2-7]{31}$/);
});
