import { confirmHarvestSchema, myListingSchema, publishSchema, saveListingSchema } from '@mavuno/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { signedIn } from '../../lib/access.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import type { PhotoStore } from './photo-store.ts';
import { addPhoto, ownPhoto, removePhoto } from './photos.ts';
import type { PromisedPickups } from './promises.ts';
import { changeListing, createListing, myListing, myListings } from './save.ts';
import { confirmHarvest, publishListing, withdrawListing } from './states.ts';

const farmer = { access: ['farmer'] } as const;
const params = z.object({ id: z.uuid() });
const photoParams = params.extend({ photoId: z.uuid() });
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const done = { 204: z.null() };

export const listingRoutes: FastifyPluginAsyncZod<{ db: Db; photos: PhotoStore; promised: PromisedPickups }> = async (app, { db, photos, promised }) => {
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
      await changeListing(db, promised, signedIn(request.user).id, request.params.id, request.body);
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
      await confirmHarvest(db, promised, signedIn(request.user).id, request.params.id, request.body);
      return reply.status(204).send(null);
    },
  );

  // A photo is sent as it is, with nothing around it. Any other type is refused before it is read.
  app.addContentTypeParser(PHOTO_TYPES, { parseAs: 'buffer', bodyLimit: MAX_PHOTO_BYTES }, (_request, body, done) => done(null, body));
  app.post(
    '/me/listings/:id/photos',
    { config: farmer, bodyLimit: MAX_PHOTO_BYTES, schema: { params, response: { 201: z.object({ id: z.uuid() }) } } },
    async (request, reply) => {
      if (!Buffer.isBuffer(request.body)) throw new Refusal(415, 'photo_unreadable');
      const id = await addPhoto(db, photos, signedIn(request.user).id, request.params.id, request.body);
      return reply.status(201).send({ id });
    },
  );

  app.get('/me/listings/:id/photos/:photoId', { config: farmer, schema: { params: photoParams } }, async (request, reply) => {
    const picture = await ownPhoto(db, photos, signedIn(request.user).id, request.params.id, request.params.photoId);
    return reply
      .headers({ 'content-type': 'image/webp', 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=86400' })
      .send(picture);
  });

  app.delete(
    '/me/listings/:id/photos/:photoId',
    { config: farmer, schema: { params: photoParams, response: done } },
    async (request, reply) => {
      await removePhoto(db, photos, signedIn(request.user).id, request.params.id, request.params.photoId);
      return reply.status(204).send(null);
    },
  );

  app.post('/me/listings/:id/withdraw', { config: farmer, schema: { params, response: done } }, async (request, reply) => {
    await withdrawListing(db, promised, signedIn(request.user).id, request.params.id);
    return reply.status(204).send(null);
  });
};
