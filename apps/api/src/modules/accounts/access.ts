import type { FastifyInstance, FastifyReply } from 'fastify';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { findSession, type NewSession } from './sessions.ts';

export const SESSION_COOKIE = 'mavuno_session';

/** `secure` is off only for http://localhost. */
export const keepSession = (reply: FastifyReply, { token, seconds }: NewSession, secure: boolean) =>
  reply.setCookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: seconds });

/** Checks each request against its route's access rule. Goes on the main app, before any route. */
export function checkAccess(app: FastifyInstance, db: Db): void {
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (request) => {
    const { access, noticesUser, whileSuspended } = request.routeOptions.config;
    // No rule means no such route: every real one has a rule, or the API would not have started.
    if (!access || (access === 'public' && !noticesUser)) return;
    const token = request.cookies[SESSION_COOKIE];
    const user = token ? await findSession(db, token) : null;
    const isStopped = user?.standing === 'suspended' || user?.standing === 'banned';
    if (access === 'public') {
      request.user = isStopped ? null : user;
      return;
    }
    if (!user) throw new Refusal(401, 'not_signed_in');
    if (isStopped && !whileSuspended) throw new Refusal(403, 'account_blocked');
    if (access !== 'signed-in' && !user.roles.some((role) => access.includes(role))) throw new Refusal(403, 'not_allowed');
    request.user = user;
  });
}
