import {
  authenticatorSchema,
  changeLanguageSchema,
  meSchema,
  registerSchema,
  requestCodeSchema,
  signInResultSchema,
  signInSchema,
  STAFF_ROLES,
  type Me,
} from '@mavuno/shared';
import { eq, sql } from 'drizzle-orm';
import type { FastifyReply } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { readSettings } from '../admin/index.ts';
import { audit } from '../audit/index.ts';
import { describeWard } from '../places/index.ts';
import { SESSION_COOKIE } from './access.ts';
import { signedIn } from '../../lib/access.ts';
import { askForAuthenticator, checkAuthenticator } from './authenticator.ts';
import { checkCode, sendCode, useCode } from './codes.ts';
import { readPass, writePass } from './pass.ts';
import { provePhone, register } from './register.ts';
import { endSession, findSession, maySignIn, startSession, type NewSession } from './sessions.ts';
import { users } from './tables.ts';

const SIGN_UP = { name: 'mavuno_sign_up', path: '/api/auth/register' };
const STAFF = { name: 'mavuno_staff', path: '/api/auth/authenticator' };

interface Options {
  db: Db;
  keys: Keys;
  /** Off only for http://localhost. */
  secureCookies: boolean;
}

export const accountRoutes: FastifyPluginAsyncZod<Options> = async (app, { db, keys, secureCookies }) => {
  const cookie = { httpOnly: true, sameSite: 'lax', secure: secureCookies } as const;
  const setSession = (reply: FastifyReply, { token, seconds }: NewSession) =>
    reply.setCookie(SESSION_COOKIE, token, { ...cookie, path: '/', maxAge: seconds });

  async function me(token: string): Promise<Me> {
    const user = signedIn(await findSession(db, token));
    return { ...user, place: await describeWard(db, user.wardId) };
  }

  app.post(
    '/auth/codes',
    { config: { access: 'public' }, schema: { body: requestCodeSchema, response: { 204: z.null() } } },
    async (request, reply) => {
      await sendCode(db, keys, { ...request.body, ip: request.ip });
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/auth/sign-in',
    { config: { access: 'public' }, schema: { body: signInSchema, response: { 200: signInResultSchema } } },
    async (request, reply) => {
      const { phone, code } = request.body;
      const codeId = await checkCode(db, keys, phone, code);
      const outcome = await db.transaction(async (tx) => {
        await useCode(tx, codeId);
        const { rows } = await tx.execute<{ id: string; name: string; allowed: boolean; roles: string[] }>(sql`
          SELECT id, name, ${maySignIn} AS allowed,
                 ARRAY(SELECT role FROM user_roles WHERE user_id = users.id) AS roles
          FROM users WHERE phone = ${phone}`);
        const user = rows[0];
        if (!user) return { status: 'new' as const };
        if (!user.allowed) throw new Refusal(403, 'account_blocked');
        await provePhone(tx, user.id);
        if (STAFF_ROLES.some((role) => user.roles.includes(role))) {
          return { status: 'authenticator' as const, userId: user.id, setupUri: await askForAuthenticator(tx, keys, user) };
        }
        await audit(tx, { actorId: user.id, action: 'user.signed_in', entityType: 'user', entityId: user.id });
        return { status: 'signed-in' as const, session: await startSession(tx, user.id, 'trader') };
      });

      if (outcome.status === 'signed-in') {
        setSession(reply, outcome.session);
        return { status: outcome.status, me: await me(outcome.session.token) };
      }
      const minutes = await readSettings(db, 'sign_up_minutes', 'staff_sign_in_minutes');
      if (outcome.status === 'authenticator') {
        const pass = writePass(keys, 'staff', outcome.userId, minutes.staff_sign_in_minutes);
        reply.setCookie(STAFF.name, pass, { ...cookie, path: STAFF.path, maxAge: minutes.staff_sign_in_minutes * 60 });
        return { status: outcome.status, setupUri: outcome.setupUri };
      }
      const pass = writePass(keys, 'sign-up', phone, minutes.sign_up_minutes);
      reply.setCookie(SIGN_UP.name, pass, { ...cookie, path: SIGN_UP.path, maxAge: minutes.sign_up_minutes * 60 });
      return { status: outcome.status };
    },
  );

  app.post(
    '/auth/authenticator',
    { config: { access: 'public' }, schema: { body: authenticatorSchema, response: { 200: meSchema } } },
    async (request, reply) => {
      const userId = readPass(keys, 'staff', request.cookies[STAFF.name]);
      if (!userId) throw new Refusal(403, 'authenticator_expired');
      await checkAuthenticator(db, keys, userId, request.body.code);
      const session = await db.transaction(async (tx) => {
        await audit(tx, { actorId: userId, action: 'user.signed_in', entityType: 'user', entityId: userId });
        return startSession(tx, userId, 'staff');
      });
      reply.clearCookie(STAFF.name, { ...cookie, path: STAFF.path });
      setSession(reply, session);
      return me(session.token);
    },
  );

  app.post(
    '/auth/register',
    { config: { access: 'public' }, schema: { body: registerSchema, response: { 201: meSchema } } },
    async (request, reply) => {
      const phone = readPass(keys, 'sign-up', request.cookies[SIGN_UP.name]);
      if (!phone) throw new Refusal(403, 'sign_up_expired');
      const session = await register(db, phone, request.body);
      reply.clearCookie(SIGN_UP.name, { ...cookie, path: SIGN_UP.path });
      setSession(reply, session);
      return reply.status(201).send(await me(session.token));
    },
  );

  app.post(
    '/auth/sign-out',
    { config: { access: 'signed-in', whileSuspended: true }, schema: { response: { 204: z.null() } } },
    async (request, reply) => {
      await endSession(db, signedIn(request.user).sessionId);
      return reply.clearCookie(SESSION_COOKIE, { ...cookie, path: '/' }).status(204).send(null);
    },
  );

  app.get('/me', { config: { access: 'signed-in', whileSuspended: true }, schema: { response: { 200: meSchema } } }, async (request) => {
    const user = signedIn(request.user);
    return { ...user, place: await describeWard(db, user.wardId) };
  });

  app.put(
    '/me/language',
    { config: { access: 'signed-in' }, schema: { body: changeLanguageSchema, response: { 204: z.null() } } },
    async (request, reply) => {
      await db.update(users).set({ language: request.body.language }).where(eq(users.id, signedIn(request.user).id));
      return reply.status(204).send(null);
    },
  );
};
