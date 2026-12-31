// Shows the newest messages from the fake SMS provider.
import { existsSync, readFileSync } from 'node:fs';

const file = new URL('../var/sms.jsonl', import.meta.url);
const lines = existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').slice(-3) : [];
if (!lines.length) console.log('No messages yet.');
for (const line of lines) {
  const { at, phone, text } = JSON.parse(line) as { at: string; phone: string; text: string };
  console.log(`${new Date(at).toLocaleTimeString()}  ${phone}\n  ${text}\n`);
}
