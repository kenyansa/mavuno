import { myRatingsSchema, rateSchema } from '@mavuno/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { signedIn } from '../../lib/access.ts';
import type { Db } from '../../lib/db.ts';
import { myRatings, rate, type Lots } from './ratings.ts';

const sides = { access: ['buyer', 'farmer'] } as const;
const params = z.object({ id: z.uuid() });
const done = { 204: z.null() };

export const trustRoutes: FastifyPluginAsyncZod<{ db: Db; lots: Lots }> = async (app, { db, lots }) => {
  app.post('/me/lots/:id/rating', { config: sides, schema: { params, body: rateSchema, response: done } }, async (request, reply) => {
    await rate(db, lots, signedIn(request.user).id, request.params.id, request.body);
    return reply.status(204).send(null);
  });

  app.get('/me/ratings', { config: sides, schema: { response: { 200: myRatingsSchema } } }, (request) =>
    myRatings(db, lots, signedIn(request.user).id),
  );
};
