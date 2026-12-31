import { placeSchema, pointSchema, wardPlaceSchema } from '@mavuno/shared';
import { eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { describeWards, wardCentre } from './describe.ts';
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

  app.get('/wards/:id', { config: { access: 'public' }, schema: { params, response: { 200: wardPlaceSchema } } }, async (request) => {
    const place = (await describeWards(db, [request.params.id])).get(request.params.id);
    if (!place) throw new Refusal(404, 'not_found');
    return place;
  });

  app.get('/wards/:id/centre', { config: { access: 'public' }, schema: { params, response: { 200: pointSchema } } }, async (request) => {
    const centre = await wardCentre(db, request.params.id);
    if (!centre) throw new Refusal(404, 'not_found');
    return centre;
  });
};
