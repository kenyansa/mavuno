import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.url(),
  /** 32 random bytes in base64. Every other key is made from it. */
  SECRET_KEY: z.base64().refine((key) => Buffer.from(key, 'base64').length === 32),
  /** Where people open the site. Changes asked for by any other site are refused. */
  WEB_ORIGIN: z.url(),
  /** Where the fake SMS provider writes. The only provider until phase 4. */
  FAKE_SMS_FILE: z.string().default('var/sms.jsonl'),
  /** Where the fake M-Pesa keeps what it was asked. */
  FAKE_MPESA_FILE: z.string().default('var/mpesa.jsonl'),
  /** Where farmers' photos are kept. */
  PHOTO_FOLDER: z.string().default('../../var/photos'),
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
