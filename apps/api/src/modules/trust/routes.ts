import {
  appealSchema, checkIdentitySchema, conductQueueSchema, decideAppealSchema, giveStrikeSchema, handleSchema, identityDetailsSchema,
  identityQueueSchema, myRatingsSchema, myStandingSchema, myTrustSchema, personDetailsSchema, personSchema,
  rateSchema, reviewStrikeSchema, sendIdentitySchema, sendReportSchema, SIDES, whySchema,
} from '@mavuno/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { signedIn, type SignedInUser } from '../../lib/access.ts';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { openDetails } from '../accounts/index.ts';
import { handleFlag } from './flags.ts';
import { checkIdentity, identityQueue, myTrust, openIdentity, sendIdentity } from './identity.ts';
import { conductQueue, personPage } from './people.ts';
import { myRatings, rate, type Lots } from './ratings.ts';
import { handleReport, sendReport } from './reports.ts';
import { appealStrike, decideAppeal, giveStrike, myStanding, reviewStrike } from './strikes.ts';

const sides = { access: ['buyer', 'farmer'] } as const;
const sidesAlways = { ...sides, whileSuspended: true } as const;
const staff = { access: ['support', 'admin'] } as const;
const admin = { access: ['admin'] } as const;
const params = z.object({ id: z.uuid() });
const done = { 204: z.null() };
const staffMember = (user: SignedInUser | null) => {
  const { id, roles } = signedIn(user);
  return { id, isAdmin: roles.includes('admin') };
};

export const trustRoutes: FastifyPluginAsyncZod<{ db: Db; keys: Keys; lots: Lots }> = async (app, { db, keys, lots }) => {
  app.post('/me/lots/:id/rating', { config: sidesAlways, schema: { params, body: rateSchema, response: done } }, async (request, reply) => {
    await rate(db, lots, signedIn(request.user).id, request.params.id, request.body);
    return reply.status(204).send(null);
  });

  app.get('/me/ratings', { config: sidesAlways, schema: { response: { 200: myRatingsSchema } } }, (request) =>
    myRatings(db, lots, signedIn(request.user).id),
  );

  app.get('/me/standing', { config: sidesAlways, schema: { response: { 200: myStandingSchema } } }, (request) =>
    myStanding(db, signedIn(request.user).id),
  );

  app.post('/me/strikes/:id/appeal', { config: sidesAlways, schema: { params, body: appealSchema, response: done } }, async (request, reply) => {
    await appealStrike(db, signedIn(request.user).id, request.params.id, request.body.reason);
    return reply.status(204).send(null);
  });

  app.post('/me/reports', { config: sidesAlways, schema: { body: sendReportSchema, response: done } }, async (request, reply) => {
    await sendReport(db, keys, lots, signedIn(request.user).id, request.body);
    return reply.status(204).send(null);
  });

  app.get('/me/trust', { config: sides, schema: { response: { 200: myTrustSchema } } }, (request) => myTrust(db, signedIn(request.user).id));

  app.post('/me/identity', { config: sides, schema: { body: sendIdentitySchema, response: done } }, async (request, reply) => {
    await sendIdentity(db, keys, signedIn(request.user).id, request.body.idNumber);
    return reply.status(204).send(null);
  });

  app.get('/admin/identity', { config: staff, schema: { response: { 200: identityQueueSchema } } }, () => identityQueue(db));

  app.post('/admin/identity/:id/details', { config: staff, schema: { params, body: whySchema, response: { 200: identityDetailsSchema } } }, (request) =>
    openIdentity(db, keys, signedIn(request.user).id, request.params.id, request.body.reason),
  );

  app.post('/admin/identity/:id', { config: staff, schema: { params, body: checkIdentitySchema, response: done } }, async (request, reply) => {
    await checkIdentity(db, signedIn(request.user).id, request.params.id, request.body.passed);
    return reply.status(204).send(null);
  });

  app.get('/admin/conduct', { config: staff, schema: { response: { 200: conductQueueSchema } } }, () => conductQueue(db));

  // Apart from the dispute, so that whoever decides one sees two sides and not two people.
  app.get(
    '/admin/lots/:id/people/:side',
    { config: staff, schema: { params: params.extend({ side: z.enum(SIDES) }), response: { 200: z.object({ id: z.uuid() }) } } },
    async (request) => {
      const sides = await lots.sidesOf(db, request.params.id);
      if (!sides) throw new Refusal(404, 'not_found');
      return { id: sides[request.params.side] };
    },
  );

  app.get('/admin/people/:id', { config: staff, schema: { params, response: { 200: personSchema } } }, (request) =>
    personPage(db, staffMember(request.user), request.params.id),
  );

  app.post('/admin/people/:id/details', { config: staff, schema: { params, body: whySchema, response: { 200: personDetailsSchema } } }, (request) =>
    openDetails(db, signedIn(request.user).id, request.params.id, request.body.reason),
  );

  app.post('/admin/people/:id/strikes', { config: staff, schema: { params, body: giveStrikeSchema, response: done } }, async (request, reply) => {
    await giveStrike(db, keys, lots, staffMember(request.user), request.params.id, request.body);
    return reply.status(204).send(null);
  });

  app.post('/admin/strikes/:id/review', { config: admin, schema: { params, body: reviewStrikeSchema, response: done } }, async (request, reply) => {
    await reviewStrike(db, keys, signedIn(request.user).id, request.params.id, request.body.ban);
    return reply.status(204).send(null);
  });

  app.post('/admin/strikes/:id/appeal', { config: staff, schema: { params, body: decideAppealSchema, response: done } }, async (request, reply) => {
    await decideAppeal(db, keys, signedIn(request.user).id, request.params.id, request.body);
    return reply.status(204).send(null);
  });

  app.post('/admin/reports/:id', { config: staff, schema: { params, body: handleSchema, response: done } }, async (request, reply) => {
    await handleReport(db, signedIn(request.user).id, request.params.id, request.body.result);
    return reply.status(204).send(null);
  });

  app.post('/admin/flags/:id', { config: staff, schema: { params, body: handleSchema, response: done } }, async (request, reply) => {
    await handleFlag(db, signedIn(request.user).id, request.params.id, request.body.result);
    return reply.status(204).send(null);
  });
};
