import { listingPageSchema, searchResultSchema, searchSchema, searchWardSchema } from '@mavuno/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../lib/db.ts';
import type { PhotoStore } from '../listings/index.ts';
import { search } from './search.ts';
import { listingPage, shownPhoto } from './shown.ts';

const params = z.object({ id: z.uuid() });

export const matchingRoutes: FastifyPluginAsyncZod<{ db: Db; photos: PhotoStore }> = async (app, { db, photos }) => {
  // Nobody is offered their own harvest, so this wants to know who asks.
  app.get(
    '/search',
    { config: { access: 'public', noticesUser: true }, schema: { querystring: searchSchema, response: { 200: searchResultSchema } } },
    (request) => search(db, request.query, request.user?.id ?? null),
  );

  app.get(
    '/listings/:id',
    {
      config: { access: 'public' },
      schema: { params, querystring: z.object({ wardId: searchWardSchema.optional() }), response: { 200: listingPageSchema } },
    },
    (request) => listingPage(db, request.params.id, request.query.wardId),
  );

  app.get(
    '/listings/:id/photos/:photoId',
    { config: { access: 'public' }, schema: { params: params.extend({ photoId: z.uuid() }) } },
    async (request, reply) => {
      const picture = await shownPhoto(db, photos, request.params.id, request.params.photoId);
      return reply
        // An hour at most, because an unsafe listing has to disappear.
        .headers({ 'content-type': 'image/webp', 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=3600' })
        .send(picture);
    },
  );
};
