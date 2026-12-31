import { answerLotSchema, bookingSchema, orderSchema, orderTermsSchema, placeOrderSchema } from '@mavuno/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { signedIn } from '../../lib/access.ts';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { answerLot, cancelOrder } from './answer.ts';
import { payOrder } from './pay.ts';
import { placeOrder } from './place.ts';
import { myBookings, myOrder, myOrders, orderTerms } from './read.ts';

const buyer = { access: ['buyer'] } as const;
const farmer = { access: ['farmer'] } as const;
const params = z.object({ id: z.uuid() });
const done = { 204: z.null() };

export const orderRoutes: FastifyPluginAsyncZod<{ db: Db; keys: Keys }> = async (app, { db, keys }) => {
  app.post(
    '/me/orders',
    { config: buyer, schema: { body: placeOrderSchema, response: { 201: z.object({ id: z.uuid() }) } } },
    async (request, reply) => reply.status(201).send({ id: await placeOrder(db, keys, signedIn(request.user).id, request.body) }),
  );

  app.get('/order-terms', { config: buyer, schema: { response: { 200: orderTermsSchema } } }, () => orderTerms(db));

  app.get('/me/orders', { config: buyer, schema: { response: { 200: z.array(orderSchema) } } }, (request) =>
    myOrders(db, keys, signedIn(request.user).id),
  );

  app.get('/me/orders/:id', { config: buyer, schema: { params, response: { 200: orderSchema } } }, (request) =>
    myOrder(db, keys, signedIn(request.user).id, request.params.id),
  );

  app.post('/me/orders/:id/cancel', { config: buyer, schema: { params, response: done } }, async (request, reply) => {
    await cancelOrder(db, keys, signedIn(request.user).id, request.params.id);
    return reply.status(204).send(null);
  });

  app.post('/me/orders/:id/pay', { config: buyer, schema: { params, response: done } }, async (request, reply) => {
    await payOrder(db, signedIn(request.user).id, request.params.id);
    return reply.status(204).send(null);
  });

  app.get('/me/bookings', { config: farmer, schema: { response: { 200: z.array(bookingSchema) } } }, (request) =>
    myBookings(db, signedIn(request.user).id),
  );

  app.post(
    '/me/bookings/:id/answer',
    { config: farmer, schema: { params, body: answerLotSchema, response: done } },
    async (request, reply) => {
      await answerLot(db, keys, signedIn(request.user).id, request.params.id, request.body.accept);
      return reply.status(204).send(null);
    },
  );
};
