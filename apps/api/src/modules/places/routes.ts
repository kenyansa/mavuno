import { placeSchema } from '@mavuno/shared';
import { eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../lib/db.ts';
import { constituencies, counties, wards } from './tables.ts';

const params = z.object({ id: z.coerce.number().int().min(1).max(32_767) });
const response = { 200: z.array(placeSchema) };

export const placesRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  // Places hardly ever change, and phones on slow networks ask for them often.
  app.addHook('onSend', async (_request, reply) => {
    if (reply.statusCode === 200) reply.header('cache-control', 'public, max-age=86400');
  });

  app.get('/counties', { config: { access: 'public' }, schema: { response } }, () =>
    db.select({ id: counties.id, name: counties.name }).from(counties).orderBy(counties.name),
  );

  app.get('/counties/:id/constituencies', { config: { access: 'public' }, schema: { params, response } }, (request) =>
    db
      .select({ id: constituencies.id, name: constituencies.name })
      .from(constituencies)
      .where(eq(constituencies.countyId, request.params.id))
      .orderBy(constituencies.name),
  );

  app.get('/constituencies/:id/wards', { config: { access: 'public' }, schema: { params, response } }, (request) =>
    db
      .select({ id: wards.id, name: wards.name })
      .from(wards)
      .where(eq(wards.constituencyId, request.params.id))
      .orderBy(wards.name),
  );
};
