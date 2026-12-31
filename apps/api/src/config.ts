import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.url(),
  PORT: z.coerce.number().int().default(4200),
  /** Addresses of the proxy in front of the API, such as `uniquelocal`. Wrong, and anyone can fake their own. */
  TRUST_PROXY: z.string().optional(),
});

export type Config = z.infer<typeof schema>;

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = schema.safeParse(env);
  // Names only: the values are secrets.
  if (!result.success) {
    const names = result.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new Error(`Missing or wrong settings: ${names}. See .env.example.`);
  }
  return result.data;
}
