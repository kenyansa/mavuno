import { apiErrorSchema, CONTACT_ISSUE, type ErrorCode } from '@mavuno/shared';
import type { FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import pg from 'pg';
import { describeError } from './log.ts';

/** An expected refusal. The web app turns the code into words, in the user's language. */
export class Refusal extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly fields: string[] | undefined;

  constructor(status: number, code: ErrorCode, fields?: string[]) {
    super(code);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

/** The name of the database rule that refused a change, if that is what went wrong. */
export function brokenConstraint(error: unknown): string | undefined {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  return cause instanceof pg.DatabaseError ? cause.constraint : undefined;
}

const body = (code: ErrorCode, fields?: string[]) => apiErrorSchema.parse({ error: { code, fields } });

export function handleErrors(app: FastifyInstance): void {
  app.setNotFoundHandler((_request, reply) => reply.status(404).send(body('not_found')));
  app.setErrorHandler((error: unknown, request, reply) => {
    if (error instanceof Refusal) return reply.status(error.status).send(body(error.code, error.fields));
    if (hasZodFastifySchemaValidationErrors(error)) {
      // A shared contact has its own explanation, unless something else is wrong too.
      const isContact = error.validation.every((issue) => issue.message === CONTACT_ISSUE);
      const fields = error.validation.map((issue) => issue.instancePath.split('/')[1] ?? '').filter(Boolean);
      return reply.status(400).send(body(isContact ? 'contact_details' : 'invalid_input', [...new Set(fields)]));
    }
    // Fastify's own: bad JSON, a body that is too large, or the wrong content type.
    const status = error instanceof Error && 'statusCode' in error ? Number(error.statusCode) : 500;
    if (status >= 400 && status < 500) return reply.status(status).send(body('invalid_input'));
    request.log.error({ error: describeError(error) }, 'Request failed');
    return reply.status(500).send(body('server_error'));
  });
}
