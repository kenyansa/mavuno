import { z } from 'zod';

/** Without it, nothing of Daraja is needed. */
const fakeMpesa = z.object({ MPESA_PROVIDER: z.literal('fake').default('fake') });
const darajaMpesa = z.object({
  MPESA_PROVIDER: z.literal('daraja'),
  DARAJA_CONSUMER_KEY: z.string().min(1),
  DARAJA_CONSUMER_SECRET: z.string().min(1),
  DARAJA_SHORTCODE: z.string().regex(/^\d{5,7}$/),
  DARAJA_PASSKEY: z.string().min(1),
  /** The one phone that the sandbox may ask. Safaricom's own test number never answers. */
  DARAJA_TEST_PHONE: z.string().regex(/^254[17]\d{8}$/).default('254708374149'),
});

const base = z.object({
  DATABASE_URL: z.url(),
  /** 32 random bytes in base64. Every other key is made from it. */
  SECRET_KEY: z.base64().refine((key) => Buffer.from(key, 'base64').length === 32),
  /** Where people open the site. Changes asked for by any other site are refused. */
  WEB_ORIGIN: z.url(),
  /** Where the fake SMS provider writes. The only provider until phase 4. */
  FAKE_SMS_FILE: z.string().default('var/sms.jsonl'),
  /** Where the fake M-Pesa keeps what it was asked. */
  FAKE_MPESA_FILE: z.string().default('var/mpesa.jsonl'),
  /** Where M-Pesa can reach us, if it can. Only https. */
  PUBLIC_URL: z.url({ protocol: /^https$/ }).optional(),
  /** Where farmers' photos are kept. */
  PHOTO_FOLDER: z.string().default('../../var/photos'),
  PORT: z.coerce.number().int().default(4200),
  /** Addresses of the proxy in front of the API, such as `uniquelocal`. Wrong, and anyone can fake their own. */
  TRUST_PROXY: z.string().optional(),
});

const withFake = base.extend(fakeMpesa.shape);
const withDaraja = base.extend(darajaMpesa.shape);

export type Config = z.infer<typeof withFake> | z.infer<typeof withDaraja>;

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // Chosen here, because a union would not say which setting is wrong.
  const result = (env['MPESA_PROVIDER'] === 'daraja' ? withDaraja : withFake).safeParse(env);
  // Names only: the values are secrets.
  if (!result.success) {
    const names = result.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new Error(`Missing or wrong settings: ${names}. See .env.example.`);
  }
  return result.data;
}
