import { z } from 'zod';
import { languageSchema } from './accounts.ts';
import { publicText } from './contacts.ts';
import { phoneSchema } from './phone.ts';
import { placeSchema, pointSchema, wardIdSchema, wardPlaceSchema } from './places.ts';
import { recordSchema } from './trust.ts';

const time = z.iso.datetime();

/** A farmer without a smartphone, signed up by an agent who has read them the rules. */
export const registerFarmerSchema = z.object({
  name: publicText(100, 2),
  phone: phoneSchema,
  wardId: wardIdSchema,
  language: languageSchema,
  pin: pointSchema.nullable(),
  rulesAccepted: z.literal(true),
});
export type RegisterFarmer = z.output<typeof registerFarmerSchema>;

/** A farm that nobody has checked yet. Who and where exactly is opened apart, with a reason. */
export const farmToVerifySchema = z.object({ id: z.uuid(), place: wardPlaceSchema, hasPin: z.boolean(), createdAt: time });
export const farmDetailsSchema = z.object({ name: z.string(), phone: z.string().nullable(), pin: pointSchema.nullable() });
export const verifyFarmSchema = z.object({
  how: z.enum(['visit', 'call']),
  /** Rule S1: not family or a friend. */
  noConflict: z.literal(true),
});
export type VerifyFarm = z.infer<typeof verifyFarmSchema>;

export const agentSchema = z.object({ id: z.uuid(), name: z.string(), counties: z.array(placeSchema) });
export type Agent = z.infer<typeof agentSchema>;
export const agentCountiesSchema = z.object({ countyIds: z.array(z.number().int().min(1).max(32_767)).max(47).transform((ids) => [...new Set(ids)]) });

export const idNumberSchema = z.string().trim().regex(/^\d{7,9}$/);
export const sendIdentitySchema = z.object({ idNumber: idNumberSchema });
export const checkIdentitySchema = z.object({ passed: z.boolean() });

export const TRUST_LEVELS = ['new', 'verified', 'trusted'] as const;
/** What someone still needs for the next level. */
export const myTrustSchema = z.object({
  level: z.enum(TRUST_LEVELS),
  identity: z.enum(['none', 'pending', 'passed', 'failed']),
  /** Empty for someone who does not sell. */
  farmVerified: z.boolean().nullable(),
  record: recordSchema,
  needs: z.object({ bookings: z.number().int(), percent: z.number().int() }),
  /** An ID number is erased after so many years. */
  keepYears: z.number().int(),
});
export type MyTrust = z.infer<typeof myTrustSchema>;
export const identityQueueSchema = z.array(z.object({ id: z.uuid(), userId: z.uuid(), sameId: z.boolean(), createdAt: time }));
export const identityDetailsSchema = z.object({ name: z.string(), idNumber: z.string() });
