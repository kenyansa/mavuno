import swagger from '@fastify/swagger';
import { sql } from 'drizzle-orm';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { jsonSchemaTransform, serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import type { Config } from './config.ts';
import { requireAccessRules } from './lib/access.ts';
import type { Db } from './lib/db.ts';
import { handleErrors } from './lib/errors.ts';
import { placesRoutes } from './modules/places/index.ts';

export interface Services {
  db: Db;
  config: Config;
  logger?: FastifyServerOptions['logger'];
}

export async function buildApp({ db, config, logger = false }: Services): Promise<FastifyInstance> {
  const app = Fastify({ logger, trustProxy: config.TRUST_PROXY ?? false, bodyLimit: 64 * 1024 });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  requireAccessRules(app);
  handleErrors(app);

  await app.register(swagger, {
    openapi: { info: { title: 'Mavuno', version: '1' } },
    transform: jsonSchemaTransform,
  });
  app.get('/api/openapi.json', { config: { access: 'public' }, schema: { hide: true } }, () => app.swagger());
  app.get('/api/health', { config: { access: 'public' } }, async () => {
    await db.execute(sql`SELECT 1`);
    return { ok: true };
  });

  await app.register(placesRoutes, { db, prefix: '/api/places' });
  return app;
}
