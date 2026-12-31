import {
  addUnitSchema,
  addVarietySchema,
  adminProductSchema,
  decideSchema,
  editProductSchema,
  productSchema,
  suggestionSchema,
  suggestSchema,
} from '@mavuno/shared';
import { and, eq } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { signedIn } from '../accounts/index.ts';
import { addUnit, addVariety, editProduct, listProducts, listProductsForAdmin, showInterest } from './products.ts';
import { decide, mySuggestions, pendingSuggestions, suggest } from './suggestions.ts';
import { productInterest } from './tables.ts';

const productId = z.object({ id: z.coerce.number().int().min(1).max(2_147_483_647) });
const done = { 204: z.null() };
const admin = { access: ['admin'] } as const;
const user = { access: 'signed-in' } as const;

export const catalogueRoutes: FastifyPluginAsyncZod<{ db: Db; keys: Keys }> = async (app, { db, keys }) => {
  app.get('/products', { config: { access: 'public' }, schema: { response: { 200: z.array(productSchema) } } }, () =>
    listProducts(db),
  );

  app.get('/me/interests', { config: user, schema: { response: { 200: z.array(z.number().int()) } } }, async (request) => {
    const mine = eq(productInterest.userId, signedIn(request.user).id);
    const rows = await db.select({ id: productInterest.productId }).from(productInterest).where(mine);
    return rows.map((row) => row.id);
  });

  app.put('/products/:id/interest', { config: user, schema: { params: productId, response: done } }, async (request, reply) => {
    await showInterest(db, signedIn(request.user).id, request.params.id);
    return reply.status(204).send(null);
  });

  app.delete('/products/:id/interest', { config: user, schema: { params: productId, response: done } }, async (request, reply) => {
    await db
      .delete(productInterest)
      .where(and(eq(productInterest.userId, signedIn(request.user).id), eq(productInterest.productId, request.params.id)));
    return reply.status(204).send(null);
  });

  app.post('/suggestions', { config: user, schema: { body: suggestSchema, response: { 201: z.null() } } }, async (request, reply) => {
    await suggest(db, signedIn(request.user).id, request.body);
    return reply.status(201).send(null);
  });

  app.get('/me/suggestions', { config: user, schema: { response: { 200: z.array(suggestionSchema) } } }, (request) =>
    mySuggestions(db, signedIn(request.user).id),
  );

  app.get('/admin/products', { config: admin, schema: { response: { 200: z.array(adminProductSchema) } } }, () =>
    listProductsForAdmin(db),
  );

  app.put(
    '/admin/products/:id',
    { config: admin, schema: { params: productId, body: editProductSchema, response: done } },
    async (request, reply) => {
      await editProduct(db, keys, signedIn(request.user).id, request.params.id, request.body);
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/admin/products/:id/varieties',
    { config: admin, schema: { params: productId, body: addVarietySchema, response: { 201: z.null() } } },
    async (request, reply) => {
      await addVariety(db, signedIn(request.user).id, request.params.id, request.body);
      return reply.status(201).send(null);
    },
  );

  app.post(
    '/admin/products/:id/units',
    { config: admin, schema: { params: productId, body: addUnitSchema, response: { 201: z.null() } } },
    async (request, reply) => {
      await addUnit(db, signedIn(request.user).id, request.params.id, request.body);
      return reply.status(201).send(null);
    },
  );

  app.get('/admin/suggestions', { config: admin, schema: { response: { 200: z.array(suggestionSchema) } } }, () =>
    pendingSuggestions(db),
  );

  app.post(
    '/admin/suggestions/:id/decision',
    { config: admin, schema: { params: z.object({ id: z.uuid() }), body: decideSchema, response: done } },
    async (request, reply) => {
      await decide(db, keys, signedIn(request.user).id, request.params.id, request.body);
      return reply.status(204).send(null);
    },
  );
};
