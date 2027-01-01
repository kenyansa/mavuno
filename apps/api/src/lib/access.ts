import type { Me, Role } from '@mavuno/shared';
import type { FastifyInstance } from 'fastify';
import { Refusal } from './errors.ts';

/** Who may call a route: anyone, anyone signed in, or only people with one of these roles. */
export type Access = 'public' | 'signed-in' | readonly Role[];

export interface SignedInUser extends Omit<Me, 'place'> {
  sessionId: string;
  wardId: number;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Set on every route that is not public, and on public ones that ask for it when someone is signed in. */
    user: SignedInUser | null;
  }
  interface FastifyContextConfig {
    access?: Access;
    /** On a public route: also find out who is asking, if they are signed in. */
    noticesUser?: boolean;
    /** Also open to someone who is suspended or banned: to finish a booking, to see why, and to appeal. */
    whileSuspended?: boolean;
  }
}

/** The only routes open to people who have not signed in. */
const PUBLIC_ROUTES = new Set([
  'GET /api/demo',
  // These two exist only while the demo is switched on.
  'POST /api/demo/start',
  'POST /api/demo/be',
  'GET /api/harvest-map',
  'GET /api/health',
  'GET /api/openapi.json',
  'GET /api/listings/:id',
  'GET /api/listings/:id/photos/:photoId',
  'GET /api/products',
  'GET /api/search',
  'GET /api/places/counties',
  'GET /api/places/counties/:id/constituencies',
  'GET /api/places/constituencies/:id/wards',
  'GET /api/places/wards/:id',
  'GET /api/places/wards/:id/centre',
  'POST /api/auth/codes',
  'POST /api/auth/sign-in',
  'POST /api/auth/register',
  'POST /api/auth/authenticator',
  // These addresses hold a secret.
  'POST /api/ussd/:secret',
  'POST /api/mpesa/callbacks/:secret/:reference',
]);

/** Stops the API from starting if a route does not say who may use it. */
export function requireAccessRules(app: FastifyInstance): void {
  app.addHook('onRoute', (route) => {
    const methods = [route.method].flat().filter((method) => method !== 'HEAD' && method !== 'OPTIONS');
    for (const method of methods) {
      const name = `${method} ${route.url}`;
      const access = route.config?.access;
      if (!access) throw new Error(`${name} does not say who may use it.`);
      if (access === 'public' && !PUBLIC_ROUTES.has(name)) throw new Error(`${name} is not on the list of public routes.`);
    }
  });
}

/** Browsers say which site a change comes from. Another site must not use our visitor's cookie. */
export function refuseOtherSites(app: FastifyInstance, webOrigin: string): void {
  app.addHook('onRequest', async (request) => {
    const { origin } = request.headers;
    if (request.method !== 'GET' && origin && origin !== webOrigin) throw new Refusal(403, 'not_allowed');
  });
}

/** The user of a route that is not public. */
export function signedIn(user: SignedInUser | null): SignedInUser {
  if (!user) throw new Refusal(401, 'not_signed_in');
  return user;
}
