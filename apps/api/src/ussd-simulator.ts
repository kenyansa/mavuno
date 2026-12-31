import { createInterface } from 'node:readline/promises';
import { normalisePhone } from '@mavuno/shared';
import { readConfig } from './config.ts';
import { deriveKeys } from './lib/crypto.ts';
import { ussdSecret } from './modules/ussd/index.ts';

// A phone in the terminal: npm run ussd -- 0712345678
// It sends what Africa's Talking would send, so the real one can take its place.

const config = readConfig();
const phone = normalisePhone(process.argv[2] ?? '');
if (!phone) {
  console.error('Usage: npm run ussd -- <phone number of a farmer>');
  process.exit(1);
}
const address = `http://localhost:${config.PORT}/api/ussd/${ussdSecret(deriveKeys(config.SECRET_KEY))}`;
const sessionId = crypto.randomUUID();
const keyboard = createInterface({ input: process.stdin, output: process.stdout });
const typed: string[] = [];
const lines = keyboard[Symbol.asyncIterator]();

for (;;) {
  const response = await fetch(address, {
    method: 'POST',
    body: new URLSearchParams({ sessionId, serviceCode: '*384#', phoneNumber: phone, text: typed.join('*') }),
  }).catch(() => null);
  if (!response?.ok) {
    console.error(response ? `The API answered ${response.status}.` : 'The API is not running. Start it with "npm run dev".');
    process.exitCode = 1;
    break;
  }
  const screen = await response.text();
  console.log(`\n${screen.slice(4)}\n`);
  if (screen.startsWith('END')) break;
  // Not keyboard.prompt(), which fails once piped answers have run out.
  process.stdout.write('> ');
  const line = await lines.next();
  if (line.done) break;
  typed.push(line.value.replaceAll('*', ' ').trim());
}
keyboard.close();
