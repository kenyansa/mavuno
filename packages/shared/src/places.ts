import { z } from 'zod';

export const placeSchema = z.object({ id: z.number().int(), name: z.string() });
export type Place = z.infer<typeof placeSchema>;
