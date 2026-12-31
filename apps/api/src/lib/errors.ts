import { apiErrorSchema, type ErrorCode } from '@mavuno/shared';
import type { FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { describeError } from './log.ts';

/** An expected refusal. The web app turns the code into words, in the user's language. */
export class Refusal extends Error {
  readonly status: number;
  readonly code: ErrorCode;

  constructor(status: number, code: ErrorCode) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

const body = (code: ErrorCode, fields?: string[]) => apiErrorSchema.parse({ error: { code, fields } });

export function handleErrors(app: FastifyInstance): void {
  app.setNotFoundHandler((_request, reply) => reply.status(404).send(body('not_found')));
  app.setErrorHandler((error: unknown, request, reply) => {
    if (error instanceof Refusal) return reply.status(error.status).send(body(error.code));
    if (hasZodFastifySchemaValidationErrors(error)) {
      const fields = error.validation.map((issue) => issue.instancePath.split('/')[1] ?? '').filter(Boolean);
      return reply.status(400).send(body('invalid_input', [...new Set(fields)]));
    }
    // Fastify's own: bad JSON, a body that is too large, or the wrong content type.
    const status = error instanceof Error && 'statusCode' in error ? Number(error.statusCode) : 500;
    if (status >= 400 && status < 500) return reply.status(status).send(body('invalid_input'));
    request.log.error({ error: describeError(error) }, 'Request failed');
    return reply.status(500).send(body('server_error'));
  });
}
