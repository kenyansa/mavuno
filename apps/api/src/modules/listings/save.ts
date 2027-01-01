import { addDays, bookableQuantity, todayInKenya, wrongAnswers, type MyListing, type Product, type SaveListing } from '@mavuno/shared';
import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { Db } from '../../lib/db.ts';
import { brokenConstraint, Refusal } from '../../lib/errors.ts';
import { mayBegin } from '../accounts/index.ts';
import { readSettings } from '../admin/index.ts';
import { audit } from '../audit/index.ts';
import { allProducts, findProduct } from '../catalogue/index.ts';
import { lockListing } from './lock.ts';
import { photosOf } from './photos.ts';
import { keepPromises, type PromisedPickups } from './promises.ts';
import { listings, type ListingRow } from './tables.ts';

function namesFor(row: ListingRow, product: Product | undefined): MyListing['names'] {
  const unit = product?.units.find((one) => one.id === row.unitId);
  // Foreign keys make sure of both.
  if (!product || !unit) throw new Error('A listing without its product or unit');
  return { product, unit, variety: product.varieties.find((one) => one.id === row.varietyId) ?? null };
}

async function readListings(db: Db, which: SQL | undefined): Promise<MyListing[]> {
  const { harvest_confirm_days_before: days } = await readSettings(db, 'harvest_confirm_days_before');
  const rows = await db.select().from(listings).where(which).orderBy(desc(listings.id)).limit(200);
  const photos = await photosOf(db, rows.map((row) => row.id));
  const products = new Map((await allProducts(db)).map((product) => [product.id, product]));
  return rows.map((row) => ({
    ...row,
    photoIds: photos.get(row.id) ?? [],
    names: namesFor(row, products.get(row.productId)),
    harvestConfirmed: row.harvestConfirmedAt !== null,
    isHidden: row.hiddenAt !== null,
    confirmFrom: addDays(row.harvestFrom, -days),
  }));
}

export interface ListingInOrder {
  farmId: string;
  names: MyListing['names'];
  varietyNote: string | null;
  unitGrams: number;
}
/** What was sold, also after the listing has ended. */
export async function describeListings(db: Db, ids: string[]): Promise<Map<string, ListingInOrder>> {
  const rows = await db.select().from(listings).where(inArray(listings.id, ids));
  const products = new Map((await allProducts(db)).map((product) => [product.id, product]));
  return new Map(
    rows.map((row) => [row.id, { farmId: row.farmId, varietyNote: row.varietyNote, unitGrams: row.unitGrams, names: namesFor(row, products.get(row.productId)) }]),
  );
}

export const myListings = (db: Db, farmerId: string): Promise<MyListing[]> =>
  readListings(db, eq(listings.farmerId, farmerId));

export async function myListing(db: Db, farmerId: string, id: string): Promise<MyListing> {
  const [listing] = await readListings(db, and(eq(listings.id, id), eq(listings.farmerId, farmerId)));
  if (!listing) throw new Refusal(404, 'not_found');
  return listing;
}

export async function checkDates(db: Db, { harvestTo, lastPickupDate }: Pick<SaveListing, 'harvestTo' | 'lastPickupDate'>): Promise<void> {
  const { listing_max_days_ahead: maxDays } = await readSettings(db, 'listing_max_days_ahead');
  const today = todayInKenya();
  const latest = addDays(today, maxDays);
  if (lastPickupDate < today || lastPickupDate > latest || harvestTo > latest) {
    throw new Refusal(400, 'invalid_input', ['lastPickupDate']);
  }
}

/** Refuses parts that do not fit the product, and fills in what the product decides. */
async function fitToProduct(db: Db, input: SaveListing, mustBeOpen: boolean) {
  const product = await findProduct(db, input.productId);
  if (!product || (mustBeOpen && product.status !== 'active')) throw new Refusal(400, 'invalid_input', ['productId']);

  const wrong: string[] = [];
  const variety = product.varieties.find((one) => one.id === input.varietyId);
  if (product.varieties.length ? !variety : input.varietyId !== null) wrong.push('varietyId');
  if (variety?.needsNote && !input.varietyNote) wrong.push('varietyNote');
  const unit = product.units.find((one) => one.id === input.unitId);
  if (!unit) wrong.push('unitId');
  const unitGrams = unit?.grams ?? input.unitGrams;
  if (unit && unitGrams === null) wrong.push('unitGrams');
  wrong.push(...wrongAnswers(product.questions, input.answers).map((key) => `answers.${key}`));
  if (wrong.length || unitGrams === null) throw new Refusal(400, 'invalid_input', wrong);

  const { quantity, varietyNote, ...rest } = input;
  return { ...rest, quantityEstimated: quantity, unitGrams, varietyNote: variety?.needsNote ? varietyNote : null };
}

/** How much can be booked, and whether a confirmed harvest still counts as confirmed. */
export async function bookable(db: Db, { quantity, harvestFrom }: { quantity: number; harvestFrom: string }, confirmed: boolean) {
  const { unconfirmed_bookable_percent: percent, harvest_confirm_days_before: days } = await readSettings(
    db,
    'unconfirmed_bookable_percent',
    'harvest_confirm_days_before',
  );
  const canConfirm = addDays(harvestFrom, -days) <= todayInKenya();
  const stays = confirmed && canConfirm;
  return { canConfirm, stays, quantityBookable: bookableQuantity(quantity, stays, percent) };
}

const farmIsTheirs = (error: unknown): never => {
  if (brokenConstraint(error) === 'listings_farm_id_farmer_id_fkey') throw new Refusal(400, 'invalid_input', ['farmId']);
  throw error;
};

export async function createListing(db: Db, farmerId: string, input: SaveListing): Promise<string> {
  await mayBegin(db, farmerId);
  const values = await fitToProduct(db, input, true);
  await checkDates(db, input);
  const { quantityBookable } = await bookable(db, input, false);
  const { open_listings_per_user: limit } = await readSettings(db, 'open_listings_per_user');
  return db
    .transaction(async (tx) => {
      // One person's listings wait for each other, or many at once would all pass the limit.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('listings ' || ${farmerId}::text, 0))`);
      const open = and(eq(listings.farmerId, farmerId), inArray(listings.status, ['draft', 'active']));
      if ((await tx.$count(listings, open)) >= limit) throw new Refusal(409, 'too_many_listings');
      const [added] = await tx.insert(listings).values({ ...values, farmerId, quantityBookable }).returning({ id: listings.id });
      const id = added?.id ?? '';
      await audit(tx, { actorId: farmerId, action: 'listing.created', entityType: 'listing', entityId: id, toStatus: 'draft' });
      return id;
    })
    .catch(farmIsTheirs);
}

/** A new date is a new promise, so the farmer is asked about it again. */
const ASK_AGAIN = { remindersSent: 0, remindedOn: null, lateToldAt: null };

const FIXED = ['farmId', 'productId', 'varietyId', 'varietyNote', 'unitId', 'unitGrams'] as const;

/** Changes anything in a draft. In an active listing, what is sold stays the same: buyers have seen it. */
export async function changeListing(
  db: Db,
  promised: PromisedPickups,
  farmerId: string,
  id: string,
  input: SaveListing,
): Promise<void> {
  await db
    .transaction(async (tx) => {
      const before = await lockListing(tx, farmerId, id);
      if (before.status !== 'draft' && before.status !== 'active') throw new Refusal(409, 'listing_not_open');
      const isDraft = before.status === 'draft';
      if (!isDraft && input.productId !== before.productId) throw new Refusal(409, 'listing_fixed');
      const values = await fitToProduct(tx, input, isDraft);
      if (!isDraft && FIXED.some((field) => values[field] !== before[field])) throw new Refusal(409, 'listing_fixed');
      await checkDates(tx, input);
      await keepPromises(tx, promised, id, input);

      const { stays, quantityBookable } = await bookable(tx, input, before.harvestConfirmedAt !== null);
      if (before.quantityHeld + before.quantityBooked > quantityBookable) throw new Refusal(409, 'quantity_promised', ['quantity']);
      await tx
        .update(listings)
        .set({
          ...values,
          quantityBookable,
          harvestConfirmedAt: stays ? before.harvestConfirmedAt : null,
          ...(input.harvestFrom === before.harvestFrom ? {} : ASK_AGAIN),
        })
        .where(and(eq(listings.id, id), eq(listings.status, before.status)));
      await audit(tx, {
        actorId: farmerId,
        action: 'listing.changed',
        entityType: 'listing',
        entityId: id,
        details: {
          quantity: [before.quantityEstimated, values.quantityEstimated],
          pricePerUnitCents: [before.pricePerUnitCents, values.pricePerUnitCents],
          harvestFrom: [before.harvestFrom, values.harvestFrom],
        },
      });
    })
    .catch(farmIsTheirs);
}
