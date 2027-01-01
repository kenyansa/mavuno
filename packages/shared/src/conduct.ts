import { z } from 'zod';
import { ROLES, STANDINGS } from './roles.ts';
import { recordSchema } from './trust.ts';

// What happens when someone breaks the rules (section 6 of the plan, "Consequences").

export const SEVERITIES = ['minor', 'serious', 'severe'] as const;
export type Severity = (typeof SEVERITIES)[number];
export const CONSEQUENCES = ['warning', 'limited', 'strike', 'suspended', 'banned'] as const;
export type Consequence = (typeof CONSEQUENCES)[number];

/** What one more breach brings, after so many of the same severity that still count. */
export function consequenceOf(severity: Severity, before: number): Consequence {
  // A ban follows once a second person has looked at it.
  if (severity === 'severe') return 'suspended';
  const steps = severity === 'minor' ? (['warning', 'limited', 'suspended'] as const) : (['strike', 'suspended', 'banned'] as const);
  return steps[Math.min(before, 2)] ?? 'suspended';
}
/** Support gives the small ones. Stopping an account is for an admin. */
export const needsAdmin = (consequence: Consequence): boolean => consequence === 'suspended' || consequence === 'banned';

/** The rules that a farmer or a buyer can break. Their words are in docs/rules.*.md. */
export const RULES = [
  'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7',
] as const;
export type Rule = (typeof RULES)[number];

const words = z.string().trim().min(1).max(1000);
const time = z.iso.datetime();

export const giveStrikeSchema = z.object({
  severity: z.enum(SEVERITIES),
  rule: z.enum(RULES),
  reason: words,
  lotId: z.uuid().nullable().default(null),
  /** What the page said it would bring. If someone else was faster, it would bring something else. */
  consequence: z.enum(CONSEQUENCES),
});
export type GiveStrike = z.output<typeof giveStrikeSchema>;
export const reviewStrikeSchema = z.object({ ban: z.boolean() });
export const decideAppealSchema = z.object({ remove: z.boolean(), answer: words });
export type DecideAppeal = z.infer<typeof decideAppealSchema>;
export const whySchema = z.object({ reason: z.string().trim().min(5).max(300) });

export const LISTING_REPORTS = ['unsafe_food', 'false_listing', 'contact_sharing', 'other'] as const;
export const LOT_REPORTS = ['abuse', 'trade_outside', 'visit', 'unsafe_food', 'other'] as const;
export const REPORT_KINDS = ['abuse', 'unsafe_food', 'contact_sharing', 'false_listing', 'trade_outside', 'visit', 'other'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
/** What is wrong with a listing, or with how the other side of a booking behaves. */
export const sendReportSchema = z.union([
  z.object({ listingId: z.uuid(), kind: z.enum(LISTING_REPORTS), text: words }),
  z.object({ lotId: z.uuid(), kind: z.enum(LOT_REPORTS), text: words }),
]);
export type SendReport = z.infer<typeof sendReportSchema>;

export const FLAG_KINDS = ['same_id', 'same_payout_phone', 'repeat_pair', 'cancels_after_contact', 'never_accepts', 'copied_photo'] as const;
export type FlagKind = (typeof FLAG_KINDS)[number];
export const HANDLED = ['dismissed', 'acted_on'] as const;
export type Handled = (typeof HANDLED)[number];
export const handleSchema = z.object({ result: z.enum(HANDLED) });
const status = z.enum(['open', ...HANDLED]);

const strikeSchema = z.object({
  id: z.uuid(),
  severity: z.enum(SEVERITIES),
  rule: z.enum(RULES),
  reason: z.string(),
  consequence: z.enum(CONSEQUENCES),
  until: time.nullable(),
  expiresAt: time,
  /** Whether it is over, or was taken back. */
  state: z.enum(['counts', 'expired', 'removed']),
  createdAt: time,
  appeal: z.object({ reason: z.string(), outcome: z.enum(['upheld', 'removed']).nullable(), answer: z.string().nullable() }).nullable(),
});
export type Strike = z.infer<typeof strikeSchema>;

export const myStandingSchema = z.object({
  standing: z.enum(STANDINGS),
  until: time.nullable(),
  /** appealUntil is empty when it is too late, or an appeal has been sent. */
  strikes: z.array(strikeSchema.extend({ appealUntil: time.nullable() })),
});
export type MyStanding = z.infer<typeof myStandingSchema>;

const flagSchema = z.object({ id: z.uuid(), kind: z.enum(FLAG_KINDS), userId: z.uuid(), otherUserId: z.uuid().nullable(), times: z.number().int(), status, createdAt: time });
const reportSchema = z.object({
  id: z.uuid(), kind: z.enum(REPORT_KINDS), text: z.string(), reportedId: z.uuid(), lotId: z.uuid().nullable(), listingId: z.uuid().nullable(), status, createdAt: time,
});

/** What staff have to look at, the oldest first. Nobody is named. */
export const conductQueueSchema = z.object({
  reports: z.array(reportSchema),
  flags: z.array(flagSchema),
  /** People with a strike that waits for a second person: an appeal, or a suspension without an end. */
  waiting: z.array(z.object({ strikeId: z.uuid(), userId: z.uuid(), why: z.enum(['appeal', 'review']), createdAt: time })),
});
export type ConductQueue = z.infer<typeof conductQueueSchema>;

/** Someone as staff see them. The name and the number are opened apart, with a reason (rule S5). */
export const personSchema = z.object({
  id: z.uuid(),
  roles: z.array(z.enum(ROLES)),
  standing: z.enum(STANDINGS),
  until: time.nullable(),
  trustLevel: z.enum(['new', 'verified', 'trusted']),
  record: recordSchema,
  strikes: z.array(strikeSchema.extend({ may: z.array(z.enum(['review', 'decide_appeal'])) })),
  reports: z.array(reportSchema),
  flags: z.array(flagSchema),
  /** What one more strike of each severity would bring. */
  next: z.record(z.enum(SEVERITIES), z.enum(CONSEQUENCES)),
});
export type PersonPage = z.infer<typeof personSchema>;

export const personDetailsSchema = z.object({ name: z.string(), businessName: z.string().nullable(), phone: z.string().nullable() });
export type PersonDetails = z.infer<typeof personDetailsSchema>;
