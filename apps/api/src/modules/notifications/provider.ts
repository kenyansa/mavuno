import { appendFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface Sms {
  phone: string;
  text: string;
}

/** Sends one SMS and gives the provider's reference for it. Throws if it was not accepted. */
export interface MessageProvider {
  send: (sms: Sms) => Promise<string>;
}

/** For development and demos: writes to a file in place of a phone. "npm run sms" reads it. */
export function fakeMessageProvider(file: string): MessageProvider {
  return {
    async send(sms) {
      const reference = `fake-${crypto.randomUUID()}`;
      await mkdir(dirname(file), { recursive: true });
      await appendFile(file, `${JSON.stringify({ at: new Date().toISOString(), ...sms })}\n`, { mode: 0o600 });
      return reference;
    },
  };
}
