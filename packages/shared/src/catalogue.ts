import { z } from 'zod';
import { optionalPublicText, publicText } from './contacts.ts';

const words = { en: z.string().min(1), sw: z.string().min(1) };
const question = { key: z.string().regex(/^[a-z_]+$/), required: z.boolean(), ...words };

/** Something to ask when a product is listed. Kept in the database, so products can differ. */
export const questionSchema = z.discriminatedUnion('type', [
  z.object({ ...question, type: z.literal('choice'), options: z.array(z.object({ value: z.string(), ...words })).min(2) }),
  z.object({ ...question, type: z.literal('number'), min: z.number(), max: z.number() }),
  z.object({ ...question, type: z.literal('date') }),
]);
export type Question = z.infer<typeof questionSchema>;

const names = { nameEn: z.string(), nameSw: z.string() };
export const varietySchema = z.object({ id: z.number().int(), ...names, needsNote: z.boolean() });
export const unitSchema = z.object({
  id: z.number().int(),
  code: z.string(),
  ...names,
  /** Empty when the farmer must estimate it. */
  grams: z.number().int().nullable(),
});

export const PRODUCT_STATUSES = ['active', 'coming_soon', 'hidden'] as const;
export const productSchema = z.object({
  id: z.number().int(),
  slug: z.string(),
  ...names,
  /** Products with the same group are one item in the menu, such as dry and green maize. */
  menuGroup: z.string().nullable(),
  status: z.enum(PRODUCT_STATUSES),
  maxDistanceKm: z.number().int().nullable(),
  questions: z.array(questionSchema),
  varieties: z.array(varietySchema),
  units: z.array(unitSchema),
});
export type Product = z.infer<typeof productSchema>;

export const adminProductSchema = productSchema.extend({ interested: z.number().int() });
export type AdminProduct = z.infer<typeof adminProductSchema>;

const productName = z.string().trim().min(2).max(60);
export const productNamesSchema = z.object({ nameEn: productName, nameSw: productName });
export const editProductSchema = productNamesSchema.extend({
  status: z.enum(PRODUCT_STATUSES),
  maxDistanceKm: z.number().int().min(1).max(2000).nullable(),
});
export type EditProduct = z.infer<typeof editProductSchema>;
export const addVarietySchema = productNamesSchema.extend({ needsNote: z.boolean() });
export type AddVariety = z.infer<typeof addVarietySchema>;
export const addUnitSchema = productNamesSchema.extend({ grams: z.number().int().min(1).max(1_000_000).nullable() });
export type AddUnit = z.infer<typeof addUnitSchema>;

export const suggestSchema = z.object({ name: publicText(60, 2), notes: optionalPublicText(300) });
export type SuggestInput = z.input<typeof suggestSchema>;

export const SUGGESTION_STATUSES = ['pending', 'approved', 'merged', 'declined'] as const;
export const suggestionSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  notes: z.string().nullable(),
  status: z.enum(SUGGESTION_STATUSES),
  /** What it became, or the product it was joined to. */
  product: z.object(names).nullable(),
  decisionReason: z.string().nullable(),
});
export type Suggestion = z.infer<typeof suggestionSchema>;

export const decideSchema = z.discriminatedUnion('decision', [
  productNamesSchema.extend({ decision: z.literal('approve') }),
  z.object({ decision: z.literal('merge'), productId: z.number().int() }),
  z.object({ decision: z.literal('decline'), reason: z.string().trim().min(5).max(300) }),
]);
export type Decision = z.infer<typeof decideSchema>;
