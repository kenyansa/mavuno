import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { hmac, same, type Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { lookSooner } from './request.ts';

/** The last part of the address that M-Pesa calls. Only M-Pesa is told. */
export const callbackSecret = (keys: Keys): string => hmac(keys.callbacks, 'mpesa').toString('base64url');

export const paymentRoutes: FastifyPluginAsyncZod<{ db: Db; keys: Keys }> = async (app, { db, keys }) => {
  const secret = Buffer.from(callbackSecret(keys));
  app.post(
    '/mpesa/callbacks/:secret',
    {
      config: { access: 'public' },
      // The address is a secret, and the log of a request holds its address.
      logLevel: 'error',
      schema: {
        params: z.object({ secret: z.string().max(200) }),
        // Whatever else it says is not used: what happened to the money, we ask M-Pesa ourselves.
        body: z.object({ reference: z.string().min(1).max(100) }),
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (request) => {
      if (!same(Buffer.from(request.params.secret), secret)) throw new Refusal(404, 'not_found');
      await lookSooner(db, request.body.reference);
      return { ok: true as const };
    },
  );
};
