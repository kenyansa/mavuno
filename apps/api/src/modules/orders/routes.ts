import {
  answerLotSchema,
  bookingSchema,
  buyerCancelSchema,
  farmerCancelSchema,
  handoverSchema,
  moneyAttentionSchema,
  orderSchema,
  orderTermsSchema,
  payoutSchema,
  pickupSchema,
  placeOrderSchema,
  reduceLotSchema,
} from '@mavuno/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { signedIn } from '../../lib/access.ts';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { receiverOf } from '../accounts/index.ts';
import { retryPayout, retryRefund } from '../payments/index.ts';
import { answerLot, cancelOrder } from './answer.ts';
import { cancelBooked, cancelByFarmer, changePickup, reduceLot } from './change.ts';
import { handOver, unlockLot } from './handover.ts';
import { payOrder } from './pay.ts';
import { placeOrder } from './place.ts';
import { attention, myBookings, myEarnings, myOrder, myOrders, orderTerms } from './read.ts';

const buyer = { access: ['buyer'] } as const;
const farmer = { access: ['farmer'] } as const;
/** What was agreed before a suspension still has to be finished. */
const buyerAlways = { ...buyer, whileSuspended: true } as const;
const farmerAlways = { ...farmer, whileSuspended: true } as const;
const admin = { access: ['admin'] } as const;
const params = z.object({ id: z.uuid() });
const lotParams = params.extend({ lotId: z.uuid() });
const done = { 204: z.null() };

export const orderRoutes: FastifyPluginAsyncZod<{ db: Db; keys: Keys }> = async (app, { db, keys }) => {
  app.post(
    '/me/orders',
    { config: buyer, schema: { body: placeOrderSchema, response: { 201: z.object({ id: z.uuid() }) } } },
    async (request, reply) => reply.status(201).send({ id: await placeOrder(db, keys, signedIn(request.user).id, request.body) }),
  );

  app.get('/order-terms', { config: buyer, schema: { response: { 200: orderTermsSchema } } }, () => orderTerms(db));

  app.get('/me/orders', { config: buyerAlways, schema: { response: { 200: z.array(orderSchema) } } }, (request) =>
    myOrders(db, keys, signedIn(request.user).id),
  );

  app.get('/me/orders/:id', { config: buyerAlways, schema: { params, response: { 200: orderSchema } } }, (request) =>
    myOrder(db, keys, signedIn(request.user).id, request.params.id),
  );

  app.post('/me/orders/:id/cancel', { config: buyerAlways, schema: { params, response: done } }, async (request, reply) => {
    await cancelOrder(db, keys, signedIn(request.user).id, request.params.id);
    return reply.status(204).send(null);
  });

  app.post('/me/orders/:id/pay', { config: buyer, schema: { params, response: done } }, async (request, reply) => {
    await payOrder(db, signedIn(request.user).id, request.params.id);
    return reply.status(204).send(null);
  });

  app.post(
    '/me/orders/:id/lots/:lotId/cancel',
    { config: buyerAlways, schema: { params: lotParams, body: buyerCancelSchema, response: done } },
    async (request, reply) => {
      const { id, lotId } = request.params;
      await cancelBooked(db, keys, signedIn(request.user).id, id, lotId, request.body.refund);
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/me/orders/:id/lots/:lotId/pickup',
    { config: buyerAlways, schema: { params: lotParams, body: pickupSchema, response: done } },
    async (request, reply) => {
      const { id, lotId } = request.params;
      await changePickup(db, keys, signedIn(request.user).id, id, lotId, request.body);
      return reply.status(204).send(null);
    },
  );

  app.get('/me/bookings', { config: farmerAlways, schema: { response: { 200: z.array(bookingSchema) } } }, (request) =>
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

  app.post(
    '/me/bookings/:id/handover',
    { config: farmerAlways, schema: { params, body: handoverSchema, response: done } },
    async (request, reply) => {
      await handOver(db, keys, signedIn(request.user).id, request.params.id, request.body);
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/me/bookings/:id/reduce',
    { config: farmerAlways, schema: { params, body: reduceLotSchema, response: done } },
    async (request, reply) => {
      await reduceLot(db, keys, signedIn(request.user).id, request.params.id, request.body.quantity);
      return reply.status(204).send(null);
    },
  );

  app.post(
    '/me/bookings/:id/cancel',
    { config: farmerAlways, schema: { params, body: farmerCancelSchema, response: done } },
    async (request, reply) => {
      await cancelByFarmer(db, keys, signedIn(request.user).id, request.params.id, request.body.reason);
      return reply.status(204).send(null);
    },
  );

  app.get('/me/earnings', { config: farmerAlways, schema: { response: { 200: z.array(payoutSchema) } } }, (request) =>
    myEarnings(db, signedIn(request.user).id),
  );

  app.get('/admin/money', { config: admin, schema: { response: { 200: moneyAttentionSchema } } }, () => attention(db));

  app.post('/admin/lots/:id/unlock', { config: admin, schema: { params, response: done } }, async (request, reply) => {
    await unlockLot(db, signedIn(request.user).id, request.params.id);
    return reply.status(204).send(null);
  });

  app.post('/admin/payouts/:id/retry', { config: admin, schema: { params, response: done } }, async (request, reply) => {
    await retryPayout(db, signedIn(request.user).id, request.params.id, receiverOf);
    return reply.status(204).send(null);
  });

  app.post('/admin/refunds/:id/retry', { config: admin, schema: { params, response: done } }, async (request, reply) => {
    await retryRefund(db, signedIn(request.user).id, request.params.id);
    return reply.status(204).send(null);
  });
};
