import type { Handover } from '@mavuno/shared';
import { and, eq, sql } from 'drizzle-orm';
import { same, type Keys } from '../../lib/crypto.ts';
import type { Db } from '../../lib/db.ts';
import { Refusal } from '../../lib/errors.ts';
import { receiverOf } from '../accounts/index.ts';
import { readSettings } from '../admin/index.ts';
import { audit } from '../audit/index.ts';
import { closeIfSoldOut } from '../listings/index.ts';
import { payFarmer } from '../payments/index.ts';
import { hashCode } from './code.ts';
import { moveLot, ownLot, promisedPickups } from './lots.ts';
import { lots } from './tables.ts';
import { soldIn, tell } from './tell.ts';

/** The farmer enters the code that the buyer gave at the farm. That ends the lot, and releases the deposit. */
export async function handOver(db: Db, keys: Keys, farmerId: string, id: string, { code, quantity }: Handover): Promise<void> {
  const { handover_tries: tries } = await readSettings(db, 'handover_tries');
  const isRight = await db.transaction(async (tx) => {
    const { order, lot } = await ownLot(tx, farmerId, id);
    if (lot.status !== 'booked' || !lot.handoverCodeHash) throw new Refusal(409, 'lot_changed');
    if (lot.handoverAttempts >= tries) throw new Refusal(429, 'handover_locked');
    // The deposit is a part of the price, so less than that cannot have been collected and paid.
    if (quantity > lot.quantity || quantity * lot.pricePerUnitCents < lot.depositCents) throw new Refusal(400, 'invalid_input', ['quantity']);
    if (!same(hashCode(keys, id, code), lot.handoverCodeHash)) {
      // Counted in a transaction that is saved, unlike one that ends in a refusal.
      await tx.update(lots).set({ handoverAttempts: sql`${lots.handoverAttempts} + 1` }).where(eq(lots.id, id));
      await audit(tx, { actorId: farmerId, action: 'lot.wrong_code', entityType: 'lot', entityId: id });
      return false;
    }
    await moveLot(tx, lot, { actorId: farmerId, to: 'completed', change: { quantityCollected: quantity }, details: { quantity } });
    await payFarmer(tx, lot, await receiverOf(tx, farmerId));
    await closeIfSoldOut(tx, promisedPickups, lot.listingId);
    await tell(tx, keys, lot.buyerId, 'lot_completed', id, { ...(await soldIn(tx, order, lot)), quantity }, null);
    return true;
  });
  if (!isRight) throw new Refusal(400, 'handover_code_wrong', ['code']);
}

/** Staff let a farmer try again, after too many wrong codes. */
export async function unlockLot(db: Db, staffId: string, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { rowCount } = await tx
      .update(lots)
      .set({ handoverAttempts: 0 })
      .where(and(eq(lots.id, id), eq(lots.status, 'booked'), sql`${lots.handoverAttempts} > 0`));
    if (!rowCount) throw new Refusal(409, 'already_decided');
    await audit(tx, { actorId: staffId, action: 'lot.unlocked', entityType: 'lot', entityId: id });
  });
}
