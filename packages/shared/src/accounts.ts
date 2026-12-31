import { z } from 'zod';
import { phoneSchema } from './phone.ts';
import { ROLES, TRADER_ROLES } from './roles.ts';

export const LANGUAGES = ['sw', 'en'] as const;
export const languageSchema = z.enum(LANGUAGES);
export type Language = z.infer<typeof languageSchema>;

/** The date of docs/rules.*.md. Change it whenever the rules change. */
export const RULES_VERSION = '2026-12-31';

const emptyToNull = (text: string) => (text === '' ? null : text);
const optionalText = (max: number) => z.string().trim().max(max).transform(emptyToNull).nullable().default(null);

export const requestCodeSchema = z.object({ phone: phoneSchema, language: languageSchema });

export const codeSchema = z.string().trim().regex(/^\d{6}$/);

export const signInSchema = z.object({
  phone: phoneSchema,
  code: codeSchema,
});

export const authenticatorSchema = z.object({ code: codeSchema });

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  businessName: optionalText(100),
  email: z.union([z.literal('').transform(() => null), z.email().max(254)]).nullable().default(null),
  roles: z
    .array(z.enum(TRADER_ROLES))
    .min(1)
    .transform((roles) => [...new Set(roles)]),
  wardId: z.number().int().min(1).max(32_767),
  language: languageSchema,
  notes: optionalText(300),
  // Accepting old rules is not accepting these.
  rulesVersion: z.literal(RULES_VERSION),
});
export type RegisterInput = z.input<typeof registerSchema>;
export type Registration = z.output<typeof registerSchema>;

export const meSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  businessName: z.string().nullable(),
  language: languageSchema,
  roles: z.array(z.enum(ROLES)),
  place: z.object({ ward: z.string(), constituency: z.string(), county: z.string() }),
});
export type Me = z.infer<typeof meSchema>;

/** After a correct SMS code: signed in, a new number that must register, or staff who need their app. */
export const signInResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('signed-in'), me: meSchema }),
  z.object({ status: z.literal('new') }),
  // The address to scan is there only until the app is set up.
  z.object({ status: z.literal('authenticator'), setupUri: z.string().nullable() }),
]);
export type SignInResult = z.infer<typeof signInResultSchema>;

export const changeLanguageSchema = z.object({ language: languageSchema });
