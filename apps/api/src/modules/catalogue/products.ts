import type { AddUnit, AddVariety, AdminProduct, EditProduct, Product } from '@mavuno/shared';
import { asc, count, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { brokenConstraint, Refusal } from '../../lib/errors.ts';
import { contactOf } from '../accounts/index.ts';
import { audit } from '../audit/index.ts';
import { queueMessage } from '../notifications/index.ts';
import { productInterest, products, units, varieties } from './tables.ts';

/** Products with everything needed to list one. There are only about 50, so they are read together. */
async function readProducts(db: Db, which?: SQL): Promise<Product[]> {
  // One after another, because this may run inside a transaction, which has a single connection.
  const found = await db.select().from(products).where(which).orderBy(asc(products.nameEn));
  const kinds = await db.select().from(varieties).orderBy(asc(varieties.id));
  const measures = await db.select().from(units).orderBy(asc(units.id));
  return found.map((product) => ({
    ...product,
    varieties: kinds.filter((variety) => variety.productId === product.id),
    units: measures.filter((unit) => unit.productId === product.id),
  }));
}

/** One product, whatever its status. */
export async function findProduct(db: Db, id: number): Promise<Product | undefined> {
  const [product] = await readProducts(db, eq(products.id, id));
  return product;
}

/** Every product, also those that are hidden. */
export const allProducts = (db: Db): Promise<Product[]> => readProducts(db);

/** What everyone sees. */
export const listProducts = (db: Db): Promise<Product[]> => readProducts(db, inArray(products.status, ['active', 'coming_soon']));

export async function listProductsForAdmin(db: Db): Promise<AdminProduct[]> {
  const [all, interest] = await Promise.all([
    readProducts(db),
    db.select({ id: productInterest.productId, people: count() }).from(productInterest).groupBy(productInterest.productId),
  ]);
  const people = new Map(interest.map((row) => [row.id, row.people]));
  return all.map((product) => ({ ...product, interested: people.get(product.id) ?? 0 }));
}

/** Adds a product that is not open yet, sold by the kilogram until an admin adds other units. */
export async function addProduct(tx: Db, names: { nameEn: string; nameSw: string }): Promise<number> {
  const slug = names.nameEn.toLowerCase().normalize('NFD').replaceAll(/[^a-z0-9]+/g, ' ').trim().replaceAll(' ', '-');
  if (!slug) throw new Refusal(400, 'invalid_input', ['nameEn']);
  const [added] = await tx
    .insert(products)
    .values({ ...names, slug, status: 'coming_soon' })
    .onConflictDoNothing({ target: products.slug })
    .returning({ id: products.id });
  if (!added) throw new Refusal(409, 'name_taken', ['nameEn']);
  await tx.insert(units).values({ productId: added.id, code: 'kg', nameEn: 'Kilogram', nameSw: 'Kilo', grams: 1000 });
  return added.id;
}

/** Changes a product. When it opens, everyone who was waiting for it is told. */
export async function editProduct(db: Db, keys: Keys, adminId: string, id: number, change: EditProduct): Promise<void> {
  await db.transaction(async (tx) => {
    const [before] = await tx.select({ status: products.status }).from(products).where(eq(products.id, id)).for('update');
    if (!before) throw new Refusal(404, 'not_found');
    const opens = change.status === 'active' && before.status !== 'active';
    if (opens && !(await tx.$count(units, eq(units.productId, id)))) throw new Refusal(409, 'product_needs_unit');

    await tx.update(products).set(change).where(eq(products.id, id));
    await audit(tx, {
      actorId: adminId,
      action: 'product.changed',
      entityType: 'product',
      entityId: String(id),
      fromStatus: before.status,
      toStatus: change.status,
      details: { maxDistanceKm: change.maxDistanceKm },
    });
    if (opens) await tellWaiting(tx, keys, id, change);
  });
}

async function tellWaiting(tx: Db, keys: Keys, productId: number, names: { nameEn: string; nameSw: string }): Promise<void> {
  const waiting = await tx.delete(productInterest).where(eq(productInterest.productId, productId)).returning();
  for (const { userId, createdAt } of waiting) {
    const contact = await contactOf(tx, userId);
    if (!contact) continue;
    await queueMessage(tx, keys, {
      ...contact,
      userId,
      // With the time they asked: a product can close, and the same person can ask again.
      eventKey: `product_opened:${productId}:${userId}:${createdAt.getTime()}`,
      template: 'product_opened',
      params: { nameEn: names.nameEn, nameSw: names.nameSw },
      secret: null,
      usefulForMinutes: 3 * 24 * 60,
    });
  }
}

/** Runs a change to a product's parts, and explains the two ways it can clash. */
async function addPart(db: Db, adminId: string, productId: number, part: string, insert: (tx: Db) => Promise<unknown>): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      await insert(tx);
      await audit(tx, {
        actorId: adminId,
        action: `product.${part}_added`,
        entityType: 'product',
        entityId: String(productId),
      });
    });
  } catch (error) {
    const constraint = brokenConstraint(error);
    if (constraint?.endsWith('_product_id_fkey')) throw new Refusal(404, 'not_found');
    if (constraint?.endsWith('_key')) throw new Refusal(409, 'name_taken', ['nameEn']);
    throw error;
  }
}

export const addVariety = (db: Db, adminId: string, productId: number, variety: AddVariety): Promise<void> =>
  addPart(db, adminId, productId, 'variety', (tx) => tx.insert(varieties).values({ ...variety, productId }));

export const addUnit = (db: Db, adminId: string, productId: number, unit: AddUnit): Promise<void> =>
  addPart(db, adminId, productId, 'unit', (tx) => {
    const code = unit.nameEn.toLowerCase().replaceAll(/[^a-z0-9]+/g, '_').replaceAll(/^_+|_+$/g, '') || 'unit';
    return tx.insert(units).values({ ...unit, productId, code });
  });

export async function showInterest(db: Db, userId: string, productId: number): Promise<void> {
  // Only for products that are not open yet. The rest can be used now.
  const added = await db.execute(sql`
    INSERT INTO product_interest (user_id, product_id)
    SELECT ${userId}, id FROM products WHERE id = ${productId} AND status = 'coming_soon'
    ON CONFLICT DO NOTHING`);
  if (added.rowCount) return;
  const [product] = await db.select({ status: products.status }).from(products).where(eq(products.id, productId));
  if (product?.status !== 'coming_soon') throw new Refusal(404, 'not_found');
}
