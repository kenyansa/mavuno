import { beSomeoneSchema, demoSchema, demoStorySchema, startDemoSchema } from '@mavuno/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { endSession, keepSession, readPass, startSession, writePass } from '../accounts/index.ts';
import { readSettings } from '../admin/index.ts';
import { audit } from '../audit/index.ts';
import { findCast, goOn, startCast, type Cast } from './cast.ts';
import { readStory } from './story.ts';

const COOKIE = 'mavuno_demo';
const PATH = '/api/demo';
const open = { access: 'public', noticesUser: true } as const;

interface Options {
  db: Db;
  keys: Keys;
  isOn: boolean;
  secureCookies: boolean;
}

export const demoRoutes: FastifyPluginAsyncZod<Options> = async (app, { db, keys, isOn, secureCookies }) => {
  const castOf = async (request: FastifyRequest): Promise<Cast | null> => {
    const castId = isOn ? readPass(keys, 'demo', request.cookies[COOKIE]) : null;
    return castId ? findCast(db, castId) : null;
  };
  const leave = async (request: FastifyRequest) => {
    if (request.user) await endSession(db, request.user.sessionId);
  };

  app.get('/demo', { config: open, schema: { response: { 200: demoSchema } } }, async (request) => {
    const cast = await castOf(request);
    return { isOn, story: cast ? await readStory(db, keys, cast, request.user?.id ?? null) : null };
  });
  if (!isOn) return;

  app.post(
    '/demo/start',
    { config: open, schema: { body: startDemoSchema, response: { 201: demoStorySchema } } },
    async (request, reply) => {
      const castId = await startCast(db, keys, request.body.language);
      await leave(request);
      const { demo_hours: hours } = await readSettings(db, 'demo_hours');
      reply.setCookie(COOKIE, writePass(keys, 'demo', castId, hours * 60), {
        httpOnly: true, sameSite: 'lax', secure: secureCookies, path: PATH, maxAge: hours * 3600,
      });
      const cast = await findCast(db, castId);
      if (!cast) throw new Error('The cast was not saved');
      return reply.status(201).send(await readStory(db, keys, cast, null));
    },
  );

  // No code and no authenticator: these people are made up, and belong to this visitor alone.
  app.post('/demo/be', { config: open, schema: { body: beSomeoneSchema, response: { 204: z.null() } } }, async (request, reply) => {
    const cast = await castOf(request);
    if (!cast) throw new Refusal(404, 'not_found');
    const { part } = request.body;
    await goOn(db, keys, cast);
    await leave(request);
    const session = await db.transaction(async (tx) => {
      await audit(tx, { actorId: cast[part], action: 'user.signed_in', entityType: 'user', entityId: cast[part], details: { demo: true } });
      return startSession(tx, cast[part], part === 'support' ? 'staff' : 'trader');
    });
    return keepSession(reply, session, secureCookies).status(204).send(null);
  });
};
