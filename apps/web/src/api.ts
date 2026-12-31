import {
  apiErrorSchema,
  meSchema,
  placeSchema,
  signInResultSchema,
  type ErrorCode,
  type Language,
  type Me,
  type RegisterInput,
} from '@mavuno/shared';
import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';

export class ApiFailure extends Error {
  readonly code: ErrorCode | 'offline';
  readonly fields: string[];

  constructor(code: ErrorCode | 'offline', fields: string[] = []) {
    super(code);
    this.code = code;
    this.fields = fields;
  }
}

async function call<Schema extends z.ZodType>(schema: Schema, method: string, url: string, body?: unknown): Promise<z.output<Schema>> {
  let response: Response;
  try {
    response = await fetch(`/api${url}`, {
      method,
      ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiFailure('offline');
  }
  const answer: unknown = response.status === 204 ? null : await response.json().catch(() => null);
  if (response.ok) return schema.parse(answer);
  const failure = apiErrorSchema.safeParse(answer);
  throw failure.success ? new ApiFailure(failure.data.error.code, failure.data.error.fields) : new ApiFailure('server_error');
}

export const api = {
  sendCode: (phone: string, language: Language) => call(z.null(), 'POST', '/auth/codes', { phone, language }),
  signIn: (phone: string, code: string) => call(signInResultSchema, 'POST', '/auth/sign-in', { phone, code }),
  authenticator: (code: string) => call(meSchema, 'POST', '/auth/authenticator', { code }),
  register: (input: RegisterInput) => call(meSchema, 'POST', '/auth/register', input),
  signOut: () => call(z.null(), 'POST', '/auth/sign-out'),
  saveLanguage: (language: Language) => call(z.null(), 'PUT', '/me/language', { language }),
};

/** Who is signed in, or null. */
export const meQuery = queryOptions({
  queryKey: ['me'],
  queryFn: async (): Promise<Me | null> => {
    try {
      return await call(meSchema, 'GET', '/me');
    } catch (error) {
      if (error instanceof ApiFailure && error.code === 'not_signed_in') return null;
      throw error;
    }
  },
});

export const placesQuery = (url: string) =>
  queryOptions({
    queryKey: ['places', url],
    queryFn: () => call(z.array(placeSchema), 'GET', `/places/${url}`),
    staleTime: Infinity,
  });
