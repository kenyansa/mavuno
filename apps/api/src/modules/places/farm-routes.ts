import { farmSchema, saveFarmSchema } from '@mavuno/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { signedIn } from '../../lib/access.ts';
import type { Db } from '../../lib/db.ts';
import { addFarm, changeFarm, ownFarms } from './farms.ts';

const farmer = { access: ['farmer'] } as const;

export const farmRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  app.get('/me/farms', { config: farmer, schema: { response: { 200: z.array(farmSchema) } } }, (request) =>
    ownFarms(db, signedIn(request.user).id),
  );

  app.post(
    '/me/farms',
    { config: farmer, schema: { body: saveFarmSchema, response: { 201: z.object({ id: z.uuid() }) } } },
    async (request, reply) => reply.status(201).send({ id: await addFarm(db, signedIn(request.user).id, request.body) }),
  );

  app.put(
    '/me/farms/:id',
    { config: farmer, schema: { params: z.object({ id: z.uuid() }), body: saveFarmSchema, response: { 204: z.null() } } },
    async (request, reply) => {
      await changeFarm(db, signedIn(request.user).id, request.params.id, request.body);
      return reply.status(204).send(null);
    },
  );
};
