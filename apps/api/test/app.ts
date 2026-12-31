import type { FastifyInstance, InjectOptions } from 'fastify';
import { RULES_VERSION, type Language, type RegisterInput } from '@mavuno/shared';
import { afterAll } from 'vitest';
import { buildApp, type Services } from '../src/app.ts';
import { readConfig } from '../src/config.ts';
import { deriveKeys } from '../src/lib/crypto.ts';
import type { Db } from '../src/lib/db.ts';
import { deliverMessages, type Sms } from '../src/modules/notifications/index.ts';

export const testConfig = readConfig({
  DATABASE_URL: 'postgresql://unused',
  SECRET_KEY: Buffer.alloc(32, 7).toString('base64'),
  WEB_ORIGIN: 'http://localhost:5180',
});
export const testKeys = deriveKeys(testConfig.SECRET_KEY);

export async function testApp(services: Pick<Services, 'db'> & Partial<Services>): Promise<FastifyInstance> {
  const app = await buildApp({ config: testConfig, ...services });
  afterAll(() => app.close());
  return app;
}

/** Sends everything waiting, and gives what arrived. */
export async function receiveSms(db: Db): Promise<Sms[]> {
  const inbox: Sms[] = [];
  const provider = {
    send: async (sms: Sms) => {
      inbox.push(sms);
      return crypto.randomUUID();
    },
  };
  while ((await deliverMessages(db, testKeys, provider, () => undefined)) > 0);
  return inbox;
}

let lastPhone = 0;
/** A made-up number that no other test in the file uses. */
export const newPhone = () => `+2547000${(lastPhone += 1).toString().padStart(5, '0')}`;

/** A browser: it keeps its cookies. */
export class Browser {
  readonly cookies = new Map<string, string>();
  readonly #app: FastifyInstance;
  readonly #db: Db;
  readonly #ip: string;

  constructor(app: FastifyInstance, db: Db, ip = '10.0.0.1') {
    this.#app = app;
    this.#db = db;
    this.#ip = ip;
  }

  async call(method: 'GET' | 'POST' | 'PUT', url: string, payload?: InjectOptions['payload']) {
    const response = await this.#app.inject({
      method,
      url: `/api${url}`,
      ...(payload === undefined ? {} : { payload }),
      cookies: Object.fromEntries(this.cookies),
      remoteAddress: this.#ip,
    });
    for (const { name, value } of response.cookies) {
      if (value) this.cookies.set(name, value);
      else this.cookies.delete(name);
    }
    const body: unknown = response.body ? response.json() : null;
    return { status: response.statusCode, body, headers: response.headers };
  }

  async getCode(phone: string, language: Language = 'en'): Promise<string> {
    const { status } = await this.call('POST', '/auth/codes', { phone, language });
    if (status !== 204) throw new Error(`No code: ${status}`);
    const sms = (await receiveSms(this.#db)).filter((message) => message.phone === phone).at(-1);
    return /\d{6}/.exec(sms?.text ?? '')?.[0] ?? '';
  }

  async signIn(phone: string) {
    return this.call('POST', '/auth/sign-in', { phone, code: await this.getCode(phone) });
  }

  async signUp(phone: string, change: Partial<RegisterInput> = {}) {
    await this.signIn(phone);
    return this.call('POST', '/auth/register', { ...person, ...change });
  }
}

export const person: RegisterInput = {
  name: 'Wanjiru Mwende',
  roles: ['farmer'],
  wardId: 1,
  language: 'sw',
  rulesVersion: RULES_VERSION,
};
