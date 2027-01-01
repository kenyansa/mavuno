import { z } from 'zod';
import { languageSchema } from './accounts.ts';

/** Who a visitor can be in the demo. The neighbours act by themselves. */
export const DEMO_PARTS = ['farmer', 'buyer', 'support'] as const;
export type DemoPart = (typeof DEMO_PARTS)[number];

/** The steps of the story, in order. */
export const DEMO_STEPS = ['publish', 'order', 'accept', 'pay', 'hand_over', 'report', 'decide'] as const;
export type DemoStep = (typeof DEMO_STEPS)[number];

export const demoStorySchema = z.object({
  /** Who the visitor is now, if anyone. */
  current: z.enum(DEMO_PARTS).nullable(),
  done: z.array(z.enum(DEMO_STEPS)),
  /** Where the steps happen. */
  harvestId: z.uuid(),
  search: z.object({ productId: z.number().int(), varietyId: z.number().int(), unitId: z.number().int(), quantity: z.number().int(), wardId: z.number().int() }),
  orderId: z.uuid().nullable(),
  /** What the buyer would read out at the farm. */
  code: z.string().nullable(),
  /** The second order, which goes wrong. */
  problemLotId: z.uuid(),
  /** False for a few seconds, until its deposit has been paid. */
  canReport: z.boolean(),
  disputeId: z.uuid().nullable(),
});
export type DemoStory = z.infer<typeof demoStorySchema>;

export const demoSchema = z.object({ isOn: z.boolean(), story: demoStorySchema.nullable() });
export type Demo = z.infer<typeof demoSchema>;

export const startDemoSchema = z.object({ language: languageSchema });
export const beSomeoneSchema = z.object({ part: z.enum(DEMO_PARTS) });
