import cookie from '@fastify/cookie';
import swagger from '@fastify/swagger';
import { sql } from 'drizzle-orm';
import Fastify, { type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import { jsonSchemaTransform, serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import type { Config } from './config.ts';
import { refuseOtherSites, requireAccessRules } from './lib/access.ts';
import { deriveKeys } from './lib/crypto.ts';
import type { Db } from './lib/db.ts';
import { handleErrors } from './lib/errors.ts';
import { accountRoutes, checkAccess } from './modules/accounts/index.ts';
import { catalogueRoutes } from './modules/catalogue/index.ts';
import { diskPhotoStore, listingRoutes } from './modules/listings/index.ts';
import { demoRoutes, guardDemoStaff } from './modules/demo/index.ts';
import { matchingRoutes } from './modules/matching/index.ts';
import { disputeRoutes } from './modules/disputes/index.ts';
import { lotOf, orderRoutes, promisedPickups, referencesOf, sidesOf } from './modules/orders/index.ts';
import { paymentRoutes } from './modules/payments/index.ts';
import { requestRoutes } from './modules/requests/index.ts';
import { agentRoutes } from './modules/agents/index.ts';
import { trustRoutes } from './modules/trust/index.ts';
import { ussdRoutes } from './modules/ussd/index.ts';
import { farmRoutes, placesRoutes } from './modules/places/index.ts';

export interface Services {
  db: Db;
  config: Config;
  logger?: FastifyBaseLogger;
}

export async function buildApp({ db, config, logger }: Services): Promise<FastifyInstance> {
  const app = Fastify({
    ...(logger ? { loggerInstance: logger } : {}),
    trustProxy: config.TRUST_PROXY ?? false, bodyLimit: 64 * 1024,
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  requireAccessRules(app);
  handleErrors(app);
  refuseOtherSites(app, config.WEB_ORIGIN);
  await app.register(cookie);
  checkAccess(app, db);
  if (config.DEMO) guardDemoStaff(app, db);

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
  await app.register(farmRoutes, { db, prefix: '/api' });
  const keys = deriveKeys(config.SECRET_KEY);
  await app.register(catalogueRoutes, { db, keys, prefix: '/api' });
  const photos = diskPhotoStore(config.PHOTO_FOLDER);
  await app.register(listingRoutes, { db, photos, promised: promisedPickups, prefix: '/api' });
  await app.register(paymentRoutes, { db, keys, prefix: '/api' });
  await app.register(orderRoutes, { db, keys, prefix: '/api' });
  await app.register(disputeRoutes, { db, keys, photos, prefix: '/api' });
  await app.register(trustRoutes, { db, keys, lots: { lotOf, referencesOf, sidesOf }, prefix: '/api' });
  await app.register(agentRoutes, { db, keys, prefix: '/api' });
  await app.register(requestRoutes, { db, keys, prefix: '/api' });
  await app.register(ussdRoutes, { db, keys, prefix: '/api' });
  await app.register(matchingRoutes, { db, photos, prefix: '/api' });
  const secureCookies = config.WEB_ORIGIN.startsWith('https:');
  await app.register(demoRoutes, { db, keys, isOn: config.DEMO, secureCookies, prefix: '/api' });
  await app.register(accountRoutes, {
    db,
    keys,
    secureCookies,
    prefix: '/api',
  });
  return app;
}
