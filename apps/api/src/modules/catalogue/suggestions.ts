import type { Decision, Suggestion } from '@mavuno/shared';
import { and, asc, desc, eq, sql, type SQL } from 'drizzle-orm';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { contactOf } from '../accounts/index.ts';
import { readSettings } from '../admin/index.ts';
import { audit } from '../audit/index.ts';
import { queueMessage } from '../notifications/index.ts';
import { addProduct } from './products.ts';
import { products, productSuggestions } from './tables.ts';

export async function suggest(db: Db, userId: string, suggestion: { name: string; notes: string | null }): Promise<void> {
  const { pending_suggestions_per_user: limit } = await readSettings(db, 'pending_suggestions_per_user');
  await db.transaction(async (tx) => {
    // One person's suggestions wait for each other, or many at once would all pass the limit.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('suggestions ' || ${userId}::text, 0))`);
    const mine = and(eq(productSuggestions.userId, userId), eq(productSuggestions.status, 'pending'));
    if ((await tx.$count(productSuggestions, mine)) >= limit) throw new Refusal(429, 'too_many_suggestions');
    await tx.insert(productSuggestions).values({ ...suggestion, userId });
  });
}

async function readSuggestions(db: Db, which: SQL, order: SQL): Promise<Suggestion[]> {
  const rows = await db
    .select({ suggestion: productSuggestions, product: { nameEn: products.nameEn, nameSw: products.nameSw } })
    .from(productSuggestions)
    .leftJoin(products, eq(products.id, productSuggestions.productId))
    .where(which)
    .orderBy(order)
    .limit(100);
  return rows.map(({ suggestion, product }) => ({ ...suggestion, product }));
}

export const mySuggestions = (db: Db, userId: string): Promise<Suggestion[]> =>
  readSuggestions(db, eq(productSuggestions.userId, userId), desc(productSuggestions.createdAt));

/** The admin's queue, oldest first. */
export const pendingSuggestions = (db: Db): Promise<Suggestion[]> =>
  readSuggestions(db, eq(productSuggestions.status, 'pending'), asc(productSuggestions.createdAt));

/** Approves, merges or declines a suggestion, and tells the person who made it. */
export async function decide(db: Db, keys: Keys, adminId: string, id: string, input: Decision): Promise<void> {
  await db.transaction(async (tx) => {
    const status = ({ approve: 'approved', merge: 'merged', decline: 'declined' } as const)[input.decision];
    let productId: number | null = null;
    let names = { nameEn: '', nameSw: '' };
    if (input.decision === 'approve') {
      names = { nameEn: input.nameEn, nameSw: input.nameSw };
      productId = await addProduct(tx, names);
    } else if (input.decision === 'merge') {
      const [product] = await tx.select().from(products).where(eq(products.id, input.productId));
      if (!product) throw new Refusal(400, 'invalid_input', ['productId']);
      names = { nameEn: product.nameEn, nameSw: product.nameSw };
      productId = product.id;
    }

    const [decided] = await tx
      .update(productSuggestions)
      .set({ status, productId, decidedBy: adminId, decisionReason: input.decision === 'decline' ? input.reason : null })
      .where(and(eq(productSuggestions.id, id), eq(productSuggestions.status, 'pending')))
      .returning({ userId: productSuggestions.userId, name: productSuggestions.name });
    // Another admin was quicker. Leaving the transaction also takes back the product added above.
    if (!decided) throw new Refusal(409, 'already_decided');

    await audit(tx, {
      actorId: adminId,
      action: 'suggestion.decided',
      entityType: 'product_suggestion',
      entityId: id,
      fromStatus: 'pending',
      toStatus: status,
      details: { productId },
    });
    const contact = await contactOf(tx, decided.userId);
    if (!contact) return;
    const message = {
      ...contact,
      userId: decided.userId,
      eventKey: `suggestion_decided:${id}`,
      secret: null,
      usefulForMinutes: 24 * 60,
    };
    const { name } = decided;
    if (status === 'merged') await queueMessage(tx, keys, { ...message, template: 'suggestion_merged', params: { name, ...names } });
    else await queueMessage(tx, keys, { ...message, template: `suggestion_${status}`, params: { name } });
  });
}
