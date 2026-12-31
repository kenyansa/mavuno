import type { FastifyInstance } from 'fastify';
import { afterAll } from 'vitest';
import { buildApp, type Services } from '../src/app.ts';
import { readConfig } from '../src/config.ts';

export const testConfig = readConfig({ DATABASE_URL: 'postgresql://unused' });

export async function testApp(services: Pick<Services, 'db'> & Partial<Services>): Promise<FastifyInstance> {
  const app = await buildApp({ config: testConfig, ...services });
  afterAll(() => app.close());
  return app;
}
