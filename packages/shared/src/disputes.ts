import { z } from 'zod';
import { namesSchema } from './listings.ts';
import { LOT_STATUSES } from './orders.ts';

/** What can be wrong, for each side. */
export const BUYER_PROBLEMS = ['not_there', 'not_as_described', 'price_changed', 'unsafe', 'other'] as const;
export const FARMER_PROBLEMS = ['no_show', 'price_pushed', 'other'] as const;
/** "no_answer" is the system's: nobody said how the pickup went. */
export const PROBLEMS = ['not_there', 'not_as_described', 'price_changed', 'unsafe', 'no_show', 'price_pushed', 'other', 'no_answer'] as const;
export type Problem = (typeof PROBLEMS)[number];
export const problemsOf = (side: Side): readonly Problem[] => (side === 'buyer' ? BUYER_PROBLEMS : FARMER_PROBLEMS);

export const SIDES = ['buyer', 'farmer'] as const;
export type Side = (typeof SIDES)[number];

export const DISPUTE_STATUSES = ['waiting_for_answer', 'waiting_for_decision', 'waiting_for_second', 'decided', 'appealed', 'closed'] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];
export const OUTCOMES = ['completed', 'refunded', 'split'] as const;
export type Outcome = (typeof OUTCOMES)[number];

const words = z.string().trim().min(1).max(1000);
export const reportProblemSchema = z.object({ kind: z.enum(PROBLEMS).exclude(['no_answer']), reason: words });
export type ReportProblem = z.infer<typeof reportProblemSchema>;
export const answerDisputeSchema = z.object({ answer: words });
export const appealSchema = z.object({ reason: words });
export const decideDisputeSchema = z
  .object({
    outcome: z.enum(OUTCOMES),
    /** Only for a split: the farmer's part of the deposit, in whole shillings. */
    farmerShareCents: z.number().int().positive().multipleOf(100).optional(),
    reason: words,
  })
  .refine((one) => (one.outcome === 'split') === (one.farmerShareCents !== undefined), { path: ['farmerShareCents'] });
export type DecideDispute = z.infer<typeof decideDisputeSchema>;
export const checkDecisionSchema = z.object({ approve: z.boolean() });

const cents = z.number().int();
const time = z.iso.datetime();

/** The booking that a dispute is about. */
export const disputedLotSchema = z.object({
  id: z.uuid(),
  orderId: z.uuid(),
  reference: z.string(),
  status: z.enum(LOT_STATUSES),
  names: z.object({ product: namesSchema, variety: namesSchema.nullable(), unit: namesSchema }),
  quantity: z.number().int(),
  pricePerUnitCents: cents,
  depositCents: cents,
  feeCents: cents,
  pickupAt: time,
});
export type DisputedLot = z.infer<typeof disputedLotSchema>;

const decisionSchema = z.object({
  round: z.number().int(),
  outcome: z.enum(OUTCOMES),
  /** What the farmer gets, and what goes back to the buyer: deposit and fee. */
  farmerCents: cents,
  buyerCents: cents,
  reason: z.string(),
  createdAt: time,
});
/** Who sent it, as a side and not a name. */
const disputeSchema = z.object({
  id: z.uuid(),
  kind: z.enum(PROBLEMS),
  status: z.enum(DISPUTE_STATUSES),
  openedBy: z.enum(SIDES).nullable(),
  reason: z.string().nullable(),
  answer: z.string().nullable(),
  answerDueAt: time.nullable(),
  decisionDueAt: time.nullable(),
  appealUntil: time.nullable(),
  createdAt: time,
  photos: z.array(z.object({ id: z.uuid(), by: z.enum(SIDES) })),
  decisions: z.array(decisionSchema),
  appeals: z.array(z.object({ by: z.enum(SIDES), reason: z.string(), createdAt: time })),
});
export type Dispute = z.infer<typeof disputeSchema>;

/** What each side may do now. */
export const DISPUTE_ACTIONS = ['report', 'answer', 'add_photo', 'accept', 'appeal'] as const;
export type DisputeAction = (typeof DISPUTE_ACTIONS)[number];
export const myDisputeSchema = z.object({
  lot: disputedLotSchema,
  side: z.enum(SIDES),
  dispute: disputeSchema.nullable(),
  may: z.array(z.enum(DISPUTE_ACTIONS)),
});
export type MyDispute = z.infer<typeof myDisputeSchema>;

/** As staff see it. */
export const staffDisputeSchema = z.object({
  lot: disputedLotSchema,
  dispute: disputeSchema,
  may: z.array(z.enum(['decide', 'check'])),
  /** A decision that waits for the second person. */
  proposed: decisionSchema.nullable(),
});
export type StaffDispute = z.infer<typeof staffDisputeSchema>;
export const disputeQueueSchema = z.array(
  z.object({
    id: z.uuid(),
    reference: z.string(),
    kind: z.enum(PROBLEMS),
    status: z.enum(DISPUTE_STATUSES),
    decisionDueAt: time.nullable(),
    createdAt: time,
  }),
);
export type DisputeQueue = z.infer<typeof disputeQueueSchema>;

/**
 * Who gets what. The fee goes back in the same proportion as the deposit, in whole shillings, because
 * a buyer who got half of what they paid for used half of the service.
 */
export function shareOut({ depositCents, feeCents }: { depositCents: number; feeCents: number }, farmerShareCents: number) {
  const depositBack = depositCents - farmerShareCents;
  const feeBack = Math.round((feeCents * depositBack) / depositCents / 100) * 100;
  return { farmerCents: farmerShareCents, depositBack, feeBack, buyerCents: depositBack + feeBack };
}

/** Who broke the agreement, going by what was reported and how it was decided. It counts in their reliability. */
export function brokenBy(kind: Problem, outcome: Outcome): Side | 'both' | null {
  // Nobody said what happened, so nobody can be blamed for it.
  if (kind === 'no_answer') return null;
  if (outcome === 'split') return 'both';
  if (outcome === 'refunded') return 'farmer';
  // The farmer won. Only a buyer who was reported had done something wrong: the others had merely complained.
  return kind === 'no_show' || kind === 'price_pushed' ? 'buyer' : null;
}
