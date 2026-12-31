import { addDays, todayInKenya } from '@mavuno/shared';
import { and, eq, gte, isNull, lt, lte, or, sql } from 'drizzle-orm';
import type { Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { tell } from '../accounts/index.ts';
import { readSettings } from '../admin/index.ts';
import { audit } from '../audit/index.ts';
import { describeListings } from './save.ts';
import { listings, type ListingRow } from './tables.ts';

const isUnconfirmed = and(eq(listings.status, 'active'), isNull(listings.harvestConfirmedAt));

async function inWords(tx: Db, rows: ListingRow[]) {
  const sold = await describeListings(tx, rows.map((row) => row.id));
  return (row: ListingRow) => {
    const product = sold.get(row.id)?.names.product;
    return { quantity: row.quantityEstimated, nameEn: product?.nameEn ?? '', nameSw: product?.nameSw ?? '', harvestFrom: row.harvestFrom };
  };
}

/**
 * Asks farmers to confirm a harvest that is near: once a day, and only so many times. Gives how many
 * were asked. Safe to repeat, because the row remembers the day.
 */
export async function remindFarmers(db: Db, keys: Keys): Promise<number> {
  const settings = await readSettings(db, 'harvest_confirm_days_before', 'harvest_reminders');
  const today = todayInKenya();
  return db.transaction(async (tx) => {
    const asked = await tx
      .update(listings)
      .set({ remindersSent: sql`${listings.remindersSent} + 1`, remindedOn: today })
      .where(
        and(
          isUnconfirmed,
          gte(listings.harvestFrom, today),
          lte(listings.harvestFrom, addDays(today, settings.harvest_confirm_days_before)),
          lt(listings.remindersSent, settings.harvest_reminders),
          or(isNull(listings.remindedOn), lt(listings.remindedOn, today)),
        ),
      )
      .returning();
    const words = await inWords(tx, asked);
    for (const row of asked) {
      await tell(tx, keys, row.farmerId, 'confirm_harvest', `${row.id}:${row.harvestFrom}:${row.remindersSent}`, words(row), null);
    }
    return asked.length;
  });
}

/**
 * The first day of harvest is over and the farmer has not said a word, so buyers can no longer find the
 * listing. Gives those that nobody has been told about yet, and marks them.
 */
export async function takeLateHarvests(tx: Db, keys: Keys): Promise<string[]> {
  const late = await tx
    .update(listings)
    .set({ lateToldAt: sql`now()` })
    .where(and(isUnconfirmed, lt(listings.harvestFrom, todayInKenya()), gte(listings.lastPickupDate, todayInKenya()), isNull(listings.lateToldAt)))
    .returning();
  const words = await inWords(tx, late);
  for (const row of late) {
    await audit(tx, { actorId: null, action: 'listing.not_confirmed', entityType: 'listing', entityId: row.id });
    await tell(tx, keys, row.farmerId, 'harvest_hidden', `${row.id}:${row.harvestFrom}`, words(row), null);
  }
  return late.map((row) => row.id);
}
