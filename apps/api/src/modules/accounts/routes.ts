import {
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
import { SESSION_COOKIE, signedIn } from './access.ts';
import { checkCode, sendCode, useCode } from './codes.ts';
import { register } from './register.ts';
import { endSession, findSession, mayUseAccount, startSession } from './sessions.ts';
import { readPass, writePass } from './sign-up-pass.ts';
import { users } from './tables.ts';

const PASS_COOKIE = 'mavuno_sign_up';

interface Options {
  db: Db;
  keys: Keys;
  /** Off only for http://localhost. */
  secureCookies: boolean;
}

export const accountRoutes: FastifyPluginAsyncZod<Options> = async (app, { db, keys, secureCookies }) => {
  const cookie = { httpOnly: true, sameSite: 'lax', secure: secureCookies } as const;
  const setSession = (reply: FastifyReply, { token, days }: { token: string; days: number }) =>
    reply.setCookie(SESSION_COOKIE, token, { ...cookie, path: '/', maxAge: days * 86_400 });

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
      const session = await db.transaction(async (tx) => {
        await useCode(tx, codeId);
        const { rows } = await tx.execute<{ id: string; allowed: boolean; roles: string[] }>(sql`
          SELECT id, ${mayUseAccount} AS allowed,
                 ARRAY(SELECT role FROM user_roles WHERE user_id = users.id) AS roles
          FROM users WHERE phone = ${phone}`);
        const user = rows[0];
        if (!user) return null;
        if (!user.allowed) throw new Refusal(403, 'account_blocked');
        // Staff also need an authenticator app, which is not built yet.
        if (STAFF_ROLES.some((role) => user.roles.includes(role))) throw new Refusal(403, 'staff_sign_in');
        await audit(tx, { actorId: user.id, action: 'user.signed_in', entityType: 'user', entityId: user.id });
        return startSession(tx, user.id);
      });

      if (session) {
        setSession(reply, session);
        return { status: 'signed-in' as const, me: await me(session.token) };
      }
      const { sign_up_minutes: minutes } = await readSettings(db, 'sign_up_minutes');
      reply.setCookie(PASS_COOKIE, writePass(keys, phone, minutes), {
        ...cookie,
        path: '/api/auth/register',
        maxAge: minutes * 60,
      });
      return { status: 'new' as const };
    },
  );

  app.post(
    '/auth/register',
    { config: { access: 'public' }, schema: { body: registerSchema, response: { 201: meSchema } } },
    async (request, reply) => {
      const phone = readPass(keys, request.cookies[PASS_COOKIE] ?? '');
      if (!phone) throw new Refusal(403, 'sign_up_expired');
      const session = await register(db, phone, request.body);
      reply.clearCookie(PASS_COOKIE, { ...cookie, path: '/api/auth/register' });
      setSession(reply, session);
      return reply.status(201).send(await me(session.token));
    },
  );

  app.post(
    '/auth/sign-out',
    { config: { access: 'signed-in' }, schema: { response: { 204: z.null() } } },
    async (request, reply) => {
      await endSession(db, signedIn(request.user).sessionId);
      return reply.clearCookie(SESSION_COOKIE, { ...cookie, path: '/' }).status(204).send(null);
    },
  );

  app.get('/me', { config: { access: 'signed-in' }, schema: { response: { 200: meSchema } } }, async (request) => {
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
