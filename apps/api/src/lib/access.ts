import type { Role } from '@mavuno/shared';
import type { FastifyInstance } from 'fastify';

/** Who may call a route: anyone, anyone signed in, or only people with one of these roles. */
export type Access = 'public' | 'signed-in' | readonly Role[];

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: Access;
  }
}

/** The only routes open to people who have not signed in. */
const PUBLIC_ROUTES = new Set([
  'GET /api/health',
  'GET /api/openapi.json',
  'GET /api/places/counties',
  'GET /api/places/counties/:id/constituencies',
  'GET /api/places/constituencies/:id/wards',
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
