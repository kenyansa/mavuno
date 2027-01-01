import { phoneSchema } from '@mavuno/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { hmac, same, type Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { dial } from './session.ts';

/** The last part of the address that Africa's Talking calls. Whoever knows it can speak for any phone. */
export const ussdSecret = (keys: Keys): string => hmac(keys.callbacks, 'ussd').toString('base64url');

/** Africa's Talking also sends the code that was dialled and the network, which we do not need. */
const callSchema = z.object({
  sessionId: z.string().min(1).max(200),
  phoneNumber: phoneSchema,
  text: z.string().max(1000).default(''),
});

export const ussdRoutes: FastifyPluginAsyncZod<{ db: Db; keys: Keys }> = async (app, { db, keys }) => {
  const secret = Buffer.from(ussdSecret(keys));
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_request, body, done) =>
    done(null, Object.fromEntries(new URLSearchParams(String(body)))),
  );
  app.post(
    '/ussd/:secret',
    {
      config: { access: 'public' },
      // The address is a secret, and the log of a request holds its address.
      logLevel: 'error',
      schema: { params: z.object({ secret: z.string().max(200) }), body: callSchema },
    },
    async (request, reply) => {
      if (!same(Buffer.from(request.params.secret), secret)) throw new Refusal(404, 'not_found');
      const { sessionId, phoneNumber: phone, text } = request.body;
      return reply.type('text/plain; charset=utf-8').send(await dial(db, keys, { sessionId, phone, text }));
    },
  );
};
