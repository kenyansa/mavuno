import { eq } from 'drizzle-orm';
import type { Keys } from '../../lib/crypto.ts';
import { tell } from '../accounts/index.ts';
import type { MoneyEvents } from '../payments/index.ts';
import { orderPaid } from './pay.ts';
import { lots, orders } from './tables.ts';
import { soldIn } from './tell.ts';

/** What orders do when money has moved. The payments module knows nothing about orders, so the worker passes this in. */
export const moneyEvents = (keys: Keys): MoneyEvents => ({
  paid: (tx, payment) => orderPaid(tx, keys, payment),
  paidOut: async (tx, payout) => {
    const [found] = await tx.select().from(lots).innerJoin(orders, eq(orders.id, lots.orderId)).where(eq(lots.id, payout.lotId));
    if (!found) throw new Error('A payout without its lot');
    await tell(tx, keys, payout.farmerId, 'payout_sent', payout.id, { ...(await soldIn(tx, found.orders, found.lots)), cents: payout.amountCents }, null);
  },
  refunded: async (tx, refund) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, refund.orderId));
    if (!order) throw new Error('A refund without its order');
    await tell(tx, keys, order.buyerId, 'money_returned', refund.id, { reference: order.reference, cents: refund.amountCents }, null);
  },
});
