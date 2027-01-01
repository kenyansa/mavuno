import { STAFF_ROLES } from '@mavuno/shared';
import { inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { disputeBetween } from '../disputes/index.ts';
import { demoPeople } from './tables.ts';

const params = z.object({ id: z.uuid() });

/**
 * Anyone can become the support person of their own cast. So that person may see the disputes of that cast, and
 * nothing else that is only for staff. Goes on the main app, after the access check and before any route.
 */
export function guardDemoStaff(app: FastifyInstance, db: Db): void {
  app.addHook('onRequest', async ({ user, routeOptions, params: given }) => {
    const { access } = routeOptions.config;
    if (!user || typeof access === 'string' || !STAFF_ROLES.some((role) => user.roles.includes(role))) return;
    const [own] = await db.select().from(demoPeople).where(inArray(demoPeople.userId, [user.id]));
    if (!own) return;
    const url = routeOptions.url ?? '';
    // The list leaves out the others by itself.
    if (url === '/api/admin/disputes') return;
    const asked = url.startsWith('/api/admin/disputes/:id') ? params.safeParse(given) : null;
    const sides = asked?.success ? await disputeBetween(db, asked.data.id) : null;
    if (!sides) throw new Refusal(403, 'not_allowed');
    const people = await db.select().from(demoPeople).where(inArray(demoPeople.userId, [sides.buyerId, sides.farmerId]));
    if (!people.length || people.some((one) => one.castId !== own.castId)) throw new Refusal(403, 'not_allowed');
  });
}
