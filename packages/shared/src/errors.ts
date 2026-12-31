import { z } from 'zod';

/** Each has a message in every language in the web app. */
export const ERROR_CODES = ['invalid_input', 'not_found', 'server_error'] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const apiErrorSchema = z.object({
  error: z.object({ code: z.enum(ERROR_CODES), fields: z.array(z.string()).optional() }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
