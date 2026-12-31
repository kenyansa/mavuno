import { acceptOffersSchema, makeOfferSchema, myRequestSchema, nearbyRequestSchema, saveRequestSchema } from '@mavuno/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { signedIn } from '../../lib/access.ts';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { acceptOffers, makeOffer, withdrawOffer } from './offer.ts';
import { postRequest, withdrawRequest } from './post.ts';
import { myRequest, myRequests, requestNear, requestsNear } from './read.ts';

const buyer = { access: ['buyer'] } as const;
const farmer = { access: ['farmer'] } as const;
const params = z.object({ id: z.uuid() });
const added = z.object({ id: z.uuid() });
const done = { 204: z.null() };

export const requestRoutes: FastifyPluginAsyncZod<{ db: Db; keys: Keys }> = async (app, { db, keys }) => {
  app.get('/me/requests', { config: buyer, schema: { response: { 200: z.array(myRequestSchema) } } }, (request) =>
    myRequests(db, signedIn(request.user).id),
  );

  app.get('/me/requests/:id', { config: buyer, schema: { params, response: { 200: myRequestSchema } } }, (request) =>
    myRequest(db, signedIn(request.user).id, request.params.id),
  );

  app.post('/me/requests', { config: buyer, schema: { body: saveRequestSchema, response: { 201: added } } }, async (request, reply) =>
    reply.status(201).send({ id: await postRequest(db, keys, signedIn(request.user).id, request.body) }),
  );

  app.post('/me/requests/:id/withdraw', { config: buyer, schema: { params, response: done } }, async (request, reply) => {
    await withdrawRequest(db, keys, signedIn(request.user).id, request.params.id);
    return reply.status(204).send(null);
  });

  // Gives the ID of the order that the offers became.
  app.post(
    '/me/requests/:id/accept',
    { config: buyer, schema: { params, body: acceptOffersSchema, response: { 201: added } } },
    async (request, reply) =>
      reply.status(201).send({ id: await acceptOffers(db, keys, signedIn(request.user).id, request.params.id, request.body) }),
  );

  app.get('/requests', { config: farmer, schema: { response: { 200: z.array(nearbyRequestSchema) } } }, (request) =>
    requestsNear(db, signedIn(request.user).id),
  );

  app.get('/requests/:id', { config: farmer, schema: { params, response: { 200: nearbyRequestSchema } } }, (request) =>
    requestNear(db, signedIn(request.user).id, request.params.id),
  );

  app.post(
    '/requests/:id/offers',
    { config: farmer, schema: { params, body: makeOfferSchema, response: { 201: added } } },
    async (request, reply) =>
      reply.status(201).send({ id: await makeOffer(db, keys, signedIn(request.user).id, request.params.id, request.body) }),
  );

  app.post('/me/offers/:id/withdraw', { config: farmer, schema: { params, response: done } }, async (request, reply) => {
    await withdrawOffer(db, signedIn(request.user).id, request.params.id);
    return reply.status(204).send(null);
  });
};
