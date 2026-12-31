import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { hmac, same, type Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { lookSooner } from './request.ts';

/** The last part of the address that M-Pesa calls. Only M-Pesa is told. */
export const callbackSecret = (keys: Keys): string => hmac(keys.callbacks, 'mpesa').toString('base64url');

/** What Daraja sends when a prompt has ended. There is more in it, such as the phone number, which we leave. */
const bodySchema = z.object({
  Body: z.object({
    stkCallback: z.object({
      CheckoutRequestID: z.string().min(1).max(100),
      CallbackMetadata: z.object({ Item: z.array(z.object({ Name: z.string(), Value: z.unknown().optional() })) }).optional(),
    }),
  }),
});

export const paymentRoutes: FastifyPluginAsyncZod<{ db: Db; keys: Keys }> = async (app, { db, keys }) => {
  const secret = Buffer.from(callbackSecret(keys));
  app.post(
    '/mpesa/callbacks/:secret/:reference',
    {
      config: { access: 'public' },
      // The address is a secret, and the log of a request holds its address.
      logLevel: 'error',
      schema: {
        params: z.object({ secret: z.string().max(200), reference: z.string().max(100) }),
        // Whether it says that the money moved is not used: that, we ask M-Pesa ourselves.
        body: bodySchema,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (request) => {
      if (!same(Buffer.from(request.params.secret), secret)) throw new Refusal(404, 'not_found');
      const { CheckoutRequestID: providerReference, CallbackMetadata: details } = request.body.Body.stkCallback;
      const receipt = z.string().min(1).max(40).safeParse(details?.Item.find((item) => item.Name === 'MpesaReceiptNumber')?.Value);
      await lookSooner(db, request.params.reference, { providerReference, receipt: receipt.data ?? null });
      return { ok: true as const };
    },
  );
};
