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

/** The same for SMS and Africa's Talking. */
const fakeSms = z.object({ SMS_PROVIDER: z.literal('fake').default('fake') });
const africasTalkingSms = z.object({
  SMS_PROVIDER: z.literal('africastalking'),
  AFRICASTALKING_API_KEY: z.string().min(1),
});

const base = z.object({
  DATABASE_URL: z.url(),
  /** 32 random bytes in base64. Every other key is made from it. */
  SECRET_KEY: z.base64().refine((key) => Buffer.from(key, 'base64').length === 32),
  /** Where people open the site. Changes asked for by any other site are refused. */
  WEB_ORIGIN: z.url(),
  /** Where the fake SMS provider writes. */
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
  /** Lets visitors become made-up people without a code. See docs/adr/0009. */
  DEMO: z.stringbool().default(false),
});

export type Config = z.infer<typeof base> &
  (z.infer<typeof fakeMpesa> | z.infer<typeof darajaMpesa>) &
  (z.infer<typeof fakeSms> | z.infer<typeof africasTalkingSms>);

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const general = base.safeParse(env);
  // Chosen here, because a union would not say which setting is wrong.
  const mpesa = (env['MPESA_PROVIDER'] === 'daraja' ? darajaMpesa : fakeMpesa).safeParse(env);
  const sms = (env['SMS_PROVIDER'] === 'africastalking' ? africasTalkingSms : fakeSms).safeParse(env);
  // Nothing that reaches a real phone may be open to people who never proved theirs.
  if (general.data?.DEMO && (mpesa.data?.MPESA_PROVIDER !== 'fake' || sms.data?.SMS_PROVIDER !== 'fake')) {
    throw new Error('DEMO works only with the fake M-Pesa and the fake SMS. See .env.example.');
  }
  if (general.success && mpesa.success && sms.success) return { ...general.data, ...mpesa.data, ...sms.data };
  // Names only: the values are secrets.
  const issues = [general, mpesa, sms].flatMap((part) => part.error?.issues ?? []);
  throw new Error(`Missing or wrong settings: ${issues.map((issue) => issue.path.join('.')).join(', ')}. See .env.example.`);
}
