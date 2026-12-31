import { confirmHarvestSchema, myListingSchema, publishSchema, saveListingSchema } from '@mavuno/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { signedIn } from '../../lib/access.ts';
import type { Db } from '../../lib/db.ts';
import { changeListing, createListing, myListing, myListings } from './save.ts';
import { confirmHarvest, publishListing, withdrawListing } from './states.ts';

const farmer = { access: ['farmer'] } as const;
const params = z.object({ id: z.uuid() });
const done = { 204: z.null() };

export const listingRoutes: FastifyPluginAsyncZod<{ db: Db }> = async (app, { db }) => {
  app.get('/me/listings', { config: farmer, schema: { response: { 200: z.array(myListingSchema) } } }, (request) =>
    myListings(db, signedIn(request.user).id),
  );

  app.get('/me/listings/:id', { config: farmer, schema: { params, response: { 200: myListingSchema } } }, (request) =>
    myListing(db, signedIn(request.user).id, request.params.id),
  );

  app.post(
    '/me/listings',
    { config: farmer, schema: { body: saveListingSchema, response: { 201: z.object({ id: z.uuid() }) } } },
    async (request, reply) => reply.status(201).send({ id: await createListing(db, signedIn(request.user).id, request.body) }),
  );

  app.put(
    '/me/listings/:id',
    { config: farmer, schema: { params, body: saveListingSchema, response: done } },
    async (request, reply) => {
      await changeListing(db, signedIn(request.user).id, request.params.id, request.body);
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/me/listings/:id/publish',
    { config: farmer, schema: { params, body: publishSchema, response: done } },
    async (request, reply) => {
      await publishListing(db, signedIn(request.user).id, request.params.id);
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/me/listings/:id/confirm',
    { config: farmer, schema: { params, body: confirmHarvestSchema, response: done } },
    async (request, reply) => {
      await confirmHarvest(db, signedIn(request.user).id, request.params.id, request.body);
      return reply.status(204).send(null);
    },
  );

  app.post('/me/listings/:id/withdraw', { config: farmer, schema: { params, response: done } }, async (request, reply) => {
    await withdrawListing(db, signedIn(request.user).id, request.params.id);
    return reply.status(204).send(null);
  });
};
