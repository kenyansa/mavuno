import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SMS_FILE = fileURLToPath(new URL('../var/e2e-sms.jsonl', import.meta.url));

/** Every SMS sent to this number, oldest first. */
export function smsTo(phone: string): string[] {
  if (!existsSync(SMS_FILE)) return [];
  return readFileSync(SMS_FILE, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { phone: string; text: string })
    .filter((sms) => sms.phone === phone)
    .map((sms) => sms.text);
}
