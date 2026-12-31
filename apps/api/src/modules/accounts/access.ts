import type { FastifyInstance } from 'fastify';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { findSession, type SignedInUser } from './sessions.ts';

declare module 'fastify' {
  interface FastifyRequest {
    /** Set on every route that is not public. */
    user: SignedInUser | null;
  }
}

export const SESSION_COOKIE = 'mavuno_session';

/** Checks each request against its route's access rule. Goes on the main app, before any route. */
export function checkAccess(app: FastifyInstance, db: Db): void {
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (request) => {
    const access = request.routeOptions.config.access;
    // No rule means no such route: every real one has a rule, or the API would not have started.
    if (!access || access === 'public') return;
    const token = request.cookies[SESSION_COOKIE];
    const user = token ? await findSession(db, token) : null;
    if (!user) throw new Refusal(401, 'not_signed_in');
    if (access !== 'signed-in' && !user.roles.some((role) => access.includes(role))) throw new Refusal(403, 'not_allowed');
    request.user = user;
  });
}

export function signedIn(user: SignedInUser | null): SignedInUser {
  if (!user) throw new Refusal(401, 'not_signed_in');
  return user;
}
