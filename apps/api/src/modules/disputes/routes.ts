import {
  answerDisputeSchema, appealSchema, checkDecisionSchema, decideDisputeSchema, disputeQueueSchema, myDisputeSchema, reportProblemSchema, staffDisputeSchema,
} from '@mavuno/shared';
import type { FastifyReply } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { signedIn } from '../../lib/access.ts';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import type { PhotoStore } from '../listings/index.ts';
import { acceptDecision, checkDecision, decideDispute } from './decide.ts';
import { disputeQueue, myDispute, myDisputePhoto, staffDispute, staffDisputePhoto } from './read.ts';
import { addDisputePhoto, answerDispute, appealDispute, reportProblem } from './report.ts';

const sides = { access: ['buyer', 'farmer'], whileSuspended: true } as const;
const staff = { access: ['support', 'admin'] } as const;
const params = z.object({ id: z.uuid() });
const photoParams = params.extend({ photoId: z.uuid() });
const done = { 204: z.null() };
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

const sendPicture = (reply: FastifyReply, picture: Buffer) =>
  reply
    .headers({ 'content-type': 'image/webp', 'x-content-type-options': 'nosniff', 'cache-control': 'private, max-age=86400' })
    .send(picture);

/** For the two sides, the ID is that of the lot: each lot has one dispute at most. */
export const disputeRoutes: FastifyPluginAsyncZod<{ db: Db; keys: Keys; photos: PhotoStore }> = async (app, { db, keys, photos }) => {
  app.get('/me/lots/:id/dispute', { config: sides, schema: { params, response: { 200: myDisputeSchema } } }, (request) =>
    myDispute(db, signedIn(request.user).id, request.params.id),
  );

  app.post('/me/lots/:id/dispute', { config: sides, schema: { params, body: reportProblemSchema, response: done } }, async (request, reply) => {
    await reportProblem(db, keys, signedIn(request.user).id, request.params.id, request.body);
    return reply.status(204).send(null);
  });

  app.post('/me/lots/:id/dispute/answer', { config: sides, schema: { params, body: answerDisputeSchema, response: done } }, async (request, reply) => {
    await answerDispute(db, signedIn(request.user).id, request.params.id, request.body.answer);
    return reply.status(204).send(null);
  });

  app.post('/me/lots/:id/dispute/accept', { config: sides, schema: { params, response: done } }, async (request, reply) => {
    await acceptDecision(db, signedIn(request.user).id, request.params.id);
    return reply.status(204).send(null);
  });

  app.post('/me/lots/:id/dispute/appeal', { config: sides, schema: { params, body: appealSchema, response: done } }, async (request, reply) => {
    await appealDispute(db, keys, signedIn(request.user).id, request.params.id, request.body.reason);
    return reply.status(204).send(null);
  });

  app.addContentTypeParser(PHOTO_TYPES, { parseAs: 'buffer', bodyLimit: MAX_PHOTO_BYTES }, (_request, body, done) => done(null, body));
  app.post(
    '/me/lots/:id/dispute/photos',
    { config: sides, bodyLimit: MAX_PHOTO_BYTES, schema: { params, response: { 201: z.object({ id: z.uuid() }) } } },
    async (request, reply) => {
      if (!Buffer.isBuffer(request.body)) throw new Refusal(415, 'photo_unreadable');
      const id = await addDisputePhoto(db, photos, signedIn(request.user).id, request.params.id, request.body);
      return reply.status(201).send({ id });
    },
  );

  app.get('/me/lots/:id/dispute/photos/:photoId', { config: sides, schema: { params: photoParams } }, async (request, reply) => {
    const { id, photoId } = request.params;
    return sendPicture(reply, await myDisputePhoto(db, photos, signedIn(request.user).id, id, photoId));
  });

  app.get('/admin/disputes', { config: staff, schema: { response: { 200: disputeQueueSchema } } }, (request) => disputeQueue(db, signedIn(request.user).id));

  app.get('/admin/disputes/:id', { config: staff, schema: { params, response: { 200: staffDisputeSchema } } }, (request) =>
    staffDispute(db, signedIn(request.user).id, request.params.id),
  );

  app.get('/admin/disputes/:id/photos/:photoId', { config: staff, schema: { params: photoParams } }, async (request, reply) =>
    sendPicture(reply, await staffDisputePhoto(db, photos, request.params.id, request.params.photoId)),
  );

  app.post('/admin/disputes/:id/decision', { config: staff, schema: { params, body: decideDisputeSchema, response: done } }, async (request, reply) => {
    await decideDispute(db, keys, signedIn(request.user).id, request.params.id, request.body);
    return reply.status(204).send(null);
  });

  app.post('/admin/disputes/:id/check', { config: staff, schema: { params, body: checkDecisionSchema, response: done } }, async (request, reply) => {
    await checkDecision(db, keys, signedIn(request.user).id, request.params.id, request.body.approve);
    return reply.status(204).send(null);
  });
};
