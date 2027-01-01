import {
  agentCountiesSchema, agentSchema, farmDetailsSchema, farmToVerifySchema, placeSchema, registerFarmerSchema, verifyFarmSchema, whySchema,
} from '@mavuno/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { signedIn } from '../../lib/access.ts';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { allAgents, assignCounties, countiesOf } from './counties.ts';
import { farmsToVerify, openFarm, registerFarmer, verifyFarm } from './farmers.ts';

const agent = { access: ['agent'] } as const;
const admin = { access: ['admin'] } as const;
const params = z.object({ id: z.uuid() });
const done = { 204: z.null() };

export const agentRoutes: FastifyPluginAsyncZod<{ db: Db; keys: Keys }> = async (app, { db, keys }) => {
  app.get('/agent/counties', { config: agent, schema: { response: { 200: z.array(placeSchema) } } }, (request) =>
    countiesOf(db, signedIn(request.user).id),
  );

  app.post('/agent/farmers', { config: agent, schema: { body: registerFarmerSchema, response: { 201: z.null() } } }, async (request, reply) => {
    await registerFarmer(db, keys, signedIn(request.user).id, request.body);
    return reply.status(201).send(null);
  });

  app.get('/agent/farms', { config: agent, schema: { response: { 200: z.array(farmToVerifySchema) } } }, (request) =>
    farmsToVerify(db, signedIn(request.user).id),
  );

  app.post('/agent/farms/:id/details', { config: agent, schema: { params, body: whySchema, response: { 200: farmDetailsSchema } } }, (request) =>
    openFarm(db, signedIn(request.user).id, request.params.id, request.body.reason),
  );

  app.post('/agent/farms/:id/verify', { config: agent, schema: { params, body: verifyFarmSchema, response: done } }, async (request, reply) => {
    await verifyFarm(db, signedIn(request.user).id, request.params.id, request.body);
    return reply.status(204).send(null);
  });

  app.get('/admin/agents', { config: admin, schema: { response: { 200: z.array(agentSchema) } } }, () => allAgents(db));

  app.put('/admin/agents/:id/counties', { config: admin, schema: { params, body: agentCountiesSchema, response: done } }, async (request, reply) => {
    await assignCounties(db, signedIn(request.user).id, request.params.id, request.body.countyIds);
    return reply.status(204).send(null);
  });
};
